#!/usr/bin/env python3
"""Dawn Deploy Gate - nothing ships without a PASS.

Run it on the STAGED deploy set (the exact directory that will be uploaded),
immediately before the deploy command. Python 3.8+, standard library only.

  check    deploy_gate.py <set_dir> [--allow-md P ...] [--config F]
           [--live-manifest M.json | --live-base URL] [--ack-new P ...]
           [--reconcile fail|report] [--json]
  stage    deploy_gate.py --stage <src_dir> <set_dir> [--config F] ...
           copies the git-tracked files of <src_dir> into <set_dir>, minus
           dot-paths, minus *.md not on the allowlist, minus the config's
           "exclude" globs - then gates <set_dir> exactly like `check`.
  baseline deploy_gate.py <set_dir> --emit-manifest out.json

FAIL (exit 1) on, unconditionally:
  - any dotfile / dot-directory anywhere in the set (.git, .github, .env ...);
    the one bounded exception is a path under .well-known/ (RFC 8615, the
    public URI namespace: assetlinks.json, security.txt) that the project
    lists in "allow_dot" - any other allow_dot entry is a usage error
  - any secret-pattern file (*.pem, *.key, *.p12, *.pfx, id_rsa*, id_ed25519*,
    basename containing "secret" or "credential", .env*)
  - any *.md not on the project's allowlist (--allow-md / config "allow_md")
  - reconcile drift vs live (new / changed / removed path) not listed in
    --ack-new, when a live baseline is given and --reconcile is "fail".
PASS = exit 0. Usage error = exit 2.

Config file (default <src_dir or set_dir>/.deploy-gate.json, optional):
  {"allow_md": ["changelog.md"], "exclude": ["test.js", "package.json"],
   "allow_dot": [".well-known/assetlinks.json"]}

Canon: dawn-anatomy/Deploy-Gate-Rules-2026-11-19.md. Shared copy, one owner:
hectorchanht/dawn-test-kit deploy-gate/. Repos call the reusable workflow
.github/workflows/deploy-gate.yml or fetch this file; never fork a copy.
"""
from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request

SECRET_GLOBS = ("*.pem", "*.key", "*.p12", "*.pfx", "id_rsa*", "id_ed25519*", "id_ecdsa*")
SECRET_WORDS = ("secret", "credential")
CONFIG_NAME = ".deploy-gate.json"
USER_AGENT = "dawn-deploy-gate/1"


# ---------------------------------------------------------------- helpers

def walk(root: str) -> list[str]:
    """Every file under root as a sorted posix relative path (dot-dirs included)."""
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in filenames:
            full = os.path.join(dirpath, name)
            out.append(os.path.relpath(full, root).replace(os.sep, "/"))
    return sorted(out)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def matches(path: str, patterns) -> bool:
    """Patterns are paths relative to the set root (globs allowed); a bare name
    matches only at the root, so allowing 'changelog.md' never waves through
    'internal/changelog.md'."""
    return any(fnmatch.fnmatchcase(path, p.lstrip("/")) for p in patterns)


WELL_KNOWN = ".well-known/"


def check_allow_dot(patterns) -> None:
    for p in patterns:
        rest = p.lstrip("/")
        if not rest.startswith(WELL_KNOWN) or is_dot(rest[len(WELL_KNOWN):]):
            raise ValueError(f"allow_dot '{p}': only paths under {WELL_KNOWN} may be allowed")


def dot_allowed(path: str, allow_dot) -> bool:
    """A dot-path ships only when listed AND its only dot component is the
    leading .well-known/ (so a glob can never wave through a nested .env)."""
    return (path.startswith(WELL_KNOWN) and not is_dot(path[len(WELL_KNOWN):])
            and matches(path, allow_dot))


def is_dot(path: str) -> bool:
    return any(part.startswith(".") for part in path.split("/"))


def is_secret(path: str) -> bool:
    base = path.rsplit("/", 1)[-1].lower()
    if base.startswith(".env"):
        return True
    if any(fnmatch.fnmatchcase(base, g) for g in SECRET_GLOBS):
        return True
    return any(w in base for w in SECRET_WORDS)


def is_md(path: str) -> bool:
    return path.lower().endswith(".md")


def load_config(path: str | None) -> dict:
    if not path or not os.path.isfile(path):
        return {}
    with open(path, encoding="utf-8") as fh:
        cfg = json.load(fh)
    if not isinstance(cfg, dict):
        raise ValueError(f"{path}: config must be a JSON object")
    for key in ("allow_md", "exclude", "allow_dot"):
        if not isinstance(cfg.get(key, []), list):
            raise ValueError(f"{path}: '{key}' must be a list of paths/globs")
    check_allow_dot(cfg.get("allow_dot", []))
    return cfg


# ---------------------------------------------------------------- privacy

def privacy_findings(files: list[str], allow_md, allow_dot=()) -> dict:
    dot, secret, md = [], [], []
    for f in files:
        if is_dot(f) and not dot_allowed(f, allow_dot):
            dot.append(f)
        if is_secret(f):
            secret.append(f)
        if is_md(f) and not matches(f, allow_md):
            md.append(f)
    return {"dotfiles": dot, "secrets": secret, "markdown": md}


# ---------------------------------------------------------------- reconcile

def manifest_of(root: str, files: list[str]) -> dict:
    return {f: sha256(os.path.join(root, f)) for f in files}


def fetch_live(base: str, path: str, timeout: float = 20.0):
    """sha256 of the live bytes at base/path, or None when live says 404/410."""
    url = base.rstrip("/") + "/" + urllib.request.quote(path)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return hashlib.sha256(r.read()).hexdigest()
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            return None
        raise


def reconcile(local: dict, live: dict | None, live_base: str | None, check_removed: bool) -> dict:
    new, changed, removed = [], [], []
    for path, digest in sorted(local.items()):
        if live is not None:
            other = live.get(path)
        else:
            other = fetch_live(live_base, path)
        if other is None:
            new.append(path)
        elif other != digest:
            changed.append(path)
    if live is not None and check_removed:
        removed = sorted(p for p in live if p not in local)
    return {"new": new, "changed": changed, "removed": removed}


# ---------------------------------------------------------------- stage

def tracked_files(src: str) -> list[str]:
    """git-tracked files of src (falls back to every file when src is no git tree)."""
    try:
        out = subprocess.run(["git", "-C", src, "ls-files", "-z"], capture_output=True, check=True)
        files = [f for f in out.stdout.decode("utf-8").split("\0") if f]
        if files:
            return sorted(files)
    except (OSError, subprocess.CalledProcessError):
        pass
    return walk(src)


def stage(src: str, dest: str, allow_md, exclude, allow_dot=()) -> dict:
    if os.path.exists(dest) and os.listdir(dest):
        raise ValueError(f"stage target {dest} exists and is not empty")
    copied, skipped = [], []
    for f in tracked_files(src):
        if (is_dot(f) and not dot_allowed(f, allow_dot)) or (is_md(f) and not matches(f, allow_md)) or matches(f, exclude):
            skipped.append(f)
            continue
        target = os.path.join(dest, f)
        os.makedirs(os.path.dirname(target) or dest, exist_ok=True)
        shutil.copy2(os.path.join(src, f), target)
        copied.append(f)
    os.makedirs(dest, exist_ok=True)
    return {"copied": len(copied), "skipped": skipped}


# ---------------------------------------------------------------- main

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="deploy_gate.py", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("set_dir", nargs="?", help="the staged deploy set to gate")
    p.add_argument("--stage", nargs=2, metavar=("SRC", "SET_DIR"),
                   help="build the deploy set from SRC's git-tracked files, then gate it")
    p.add_argument("--config", help=f"JSON config (default: <src or set>/{CONFIG_NAME})")
    p.add_argument("--allow-md", action="append", default=[], metavar="PATH",
                   help="a deliberately public .md path or glob (repeatable)")
    p.add_argument("--allow-dot", action="append", default=[], metavar="PATH",
                   help="a public path under .well-known/ that may ship (repeatable)")
    p.add_argument("--live-manifest", help="live baseline: JSON {path: sha256}")
    p.add_argument("--live-base", help="live baseline: origin URL; each path's live bytes are fetched")
    p.add_argument("--ack-new", action="append", default=[], metavar="PATH",
                   help="acknowledge an intentional new/changed/removed path (repeatable, globs ok)")
    p.add_argument("--reconcile", choices=("fail", "report"), default="fail",
                   help="unacknowledged drift fails (default) or is only reported")
    p.add_argument("--emit-manifest", metavar="OUT", help="write {path: sha256} of the set and exit")
    p.add_argument("--json", action="store_true", help="print the report as JSON")
    return p


def run(argv=None) -> int:
    args = build_parser().parse_args(argv)
    if args.stage and args.set_dir:
        print("deploy_gate: give either <set_dir> or --stage SRC SET_DIR, not both", file=sys.stderr)
        return 2
    set_dir = args.stage[1] if args.stage else args.set_dir
    if not set_dir:
        print("deploy_gate: missing <set_dir> (see --help)", file=sys.stderr)
        return 2
    if args.live_manifest and args.live_base:
        print("deploy_gate: --live-manifest and --live-base are exclusive", file=sys.stderr)
        return 2
    cfg_path = args.config or os.path.join(args.stage[0] if args.stage else set_dir, CONFIG_NAME)
    try:
        cfg = load_config(cfg_path)
    except (ValueError, json.JSONDecodeError) as e:
        print(f"deploy_gate: bad config: {e}", file=sys.stderr)
        return 2
    allow_md = list(cfg.get("allow_md", [])) + args.allow_md
    exclude = list(cfg.get("exclude", []))
    allow_dot = list(cfg.get("allow_dot", [])) + args.allow_dot
    try:
        check_allow_dot(allow_dot)
    except ValueError as e:
        print(f"deploy_gate: {e}", file=sys.stderr)
        return 2

    report: dict = {"set": os.path.abspath(set_dir), "allow_md": allow_md, "allow_dot": allow_dot}
    if args.stage:
        src = args.stage[0]
        if not os.path.isdir(src):
            print(f"deploy_gate: stage source {src} is not a directory", file=sys.stderr)
            return 2
        try:
            report["stage"] = stage(src, set_dir, allow_md, exclude, allow_dot)
        except ValueError as e:
            print(f"deploy_gate: {e}", file=sys.stderr)
            return 2
    if not os.path.isdir(set_dir):
        print(f"deploy_gate: {set_dir} is not a directory", file=sys.stderr)
        return 2

    files = walk(set_dir)
    report["files"] = len(files)
    if args.emit_manifest:
        with open(args.emit_manifest, "w", encoding="utf-8") as fh:
            json.dump(manifest_of(set_dir, files), fh, indent=1, sort_keys=True)
        print(f"deploy_gate: manifest of {len(files)} files -> {args.emit_manifest}")
        return 0

    failures = privacy_findings(files, allow_md, allow_dot)
    if args.live_manifest or args.live_base:
        live = None
        if args.live_manifest:
            with open(args.live_manifest, encoding="utf-8") as fh:
                live = json.load(fh)
        try:
            drift = reconcile(manifest_of(set_dir, files), live, args.live_base,
                              check_removed=live is not None)
        except (urllib.error.URLError, OSError) as e:
            print(f"deploy_gate: FAIL - live baseline unreachable: {e}", file=sys.stderr)
            return 1
        report["reconcile"] = drift
        unacked = {k: [p for p in v if not matches(p, args.ack_new)] for k, v in drift.items()}
        report["reconcile_mode"] = args.reconcile
        if args.reconcile == "fail":
            failures.update({f"unacked_{k}": v for k, v in unacked.items()})
    report["failures"] = {k: v for k, v in failures.items() if v}
    report["result"] = "FAIL" if report["failures"] else "PASS"

    if args.json:
        print(json.dumps(report, indent=1))
    else:
        print_report(report)
    return 1 if report["failures"] else 0


def print_report(r: dict) -> None:
    if "stage" in r:
        print(f"stage: copied {r['stage']['copied']} files, skipped {len(r['stage']['skipped'])}")
        for s in r["stage"]["skipped"]:
            print(f"  skipped (never ships): {s}")
    if "reconcile" in r:
        for k, v in r["reconcile"].items():
            for p in v:
                print(f"  reconcile {k}: {p}")
    for cat, paths in r["failures"].items():
        print(f"FAIL {cat}: {len(paths)}")
        for p in paths[:50]:
            print(f"  {p}")
        if len(paths) > 50:
            print(f"  ... {len(paths) - 50} more")
    print(f"deploy_gate: {r['result']} - {r['files']} files in {r['set']}")


if __name__ == "__main__":
    sys.exit(run())
