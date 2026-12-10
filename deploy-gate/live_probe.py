#!/usr/bin/env python3
"""Fleet live leak probe - stage 10 of the deploy pipeline, run fleet-wide.

Asks every live Dawn property for the never-ship paths a repo tree carries
(.git/, .github/, .env, README.md, CLAUDE.md, .planning/ ...) and FAILS (exit 1)
when any is served as a real file. An HTML answer (the SPA / 404 page) is not a
leak. The property list is read live from the portfolio's products.json, the
one owner of that fact - no copied list to go stale.

  live_probe.py [--products URL_OR_FILE] [--json]
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import sys
import urllib.error
import urllib.request

PRODUCTS = "https://dawnstudio.app/products.json"
USER_AGENT = "dawn-deploy-gate-probe/1"
# Never-ship probes: secrets/internal first, then repo-tooling files.
PATHS = (
    ".git/HEAD", ".git/config", ".env", ".env.production", ".dev.vars",
    ".planning/STATE.md", ".planning/ROADMAP.md", "CLAUDE.md", "AGENTS.md",
    "DECISIONS.md", "README.md", ".gitignore", ".github/workflows/test.yml",
    ".github/workflows/deploy.yml", ".github/dawn-gate/check.py", ".codegraph/codegraph.db",
)
SEVERE = (".git/", ".env", ".dev.vars", ".planning/", "CLAUDE.md", "AGENTS.md", ".codegraph/")


def load_products(src: str) -> list[str]:
    if src.startswith("http"):
        req = urllib.request.Request(src, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.load(r)
    else:
        with open(src, encoding="utf-8") as fh:
            data = json.load(fh)
    items = data if isinstance(data, list) else data.get("products", [])
    origins = []
    for p in items:
        url = (p or {}).get("url", "")
        if url.startswith("https://"):
            origin = "/".join(url.split("/")[:3]) + "/"
            if origin not in origins:
                origins.append(origin)
    return origins


def is_leak(status: int, content_type: str, head: bytes) -> bool:
    """A real file answered - not the HTML fallback/404 page."""
    if status != 200:
        return False
    if "text/html" in content_type.lower():
        return False
    start = head.lstrip()[:15].lower()
    return not (start.startswith(b"<!doctype") or start.startswith(b"<html"))


def probe(origin: str, timeout: float = 15.0) -> dict:
    hits, errors = [], []
    for path in PATHS:
        req = urllib.request.Request(origin + path, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                if is_leak(r.status, r.headers.get("content-type", ""), r.read(256)):
                    hits.append(path)
        except urllib.error.HTTPError:
            pass
        except (urllib.error.URLError, OSError) as e:
            errors.append(f"{path}: {e}")
            break
    severe = [h for h in hits if h.startswith(SEVERE)]
    return {"origin": origin, "leaks": hits, "severe": severe, "errors": errors}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--products", default=PRODUCTS)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    origins = load_products(a.products)
    with cf.ThreadPoolExecutor(12) as ex:
        results = list(ex.map(probe, origins))
    leaking = [r for r in results if r["leaks"]]
    severe = [r for r in results if r["severe"]]
    unreachable = [r for r in results if r["errors"]]
    if a.json:
        print(json.dumps({"properties": len(results), "leaking": leaking, "unreachable": unreachable}, indent=1))
    else:
        for r in results:
            tag = "SEVERE" if r["severe"] else "LEAK  " if r["leaks"] else "ERROR " if r["errors"] else "ok    "
            print(f"{tag} {r['origin']} {' '.join(r['leaks'] or r['errors'])}".rstrip())
        print(f"live_probe: {len(results)} properties, {len(leaking)} serve never-ship files "
              f"({len(severe)} severe), {len(unreachable)} unreachable")
    return 1 if leaking else 0


if __name__ == "__main__":
    sys.exit(main())
