#!/usr/bin/env python3
"""Run check-site.py over a fleet of landing repo checkouts and print a pass/fail table.

  fleet.py DIR [DIR ...] [--json out.json] [--md out.md]

Each DIR is a landing repo checkout; its own vendored .smoke/check-site.py is used when
present (that is what ships), else the canonical one next to this file.
Exit 1 if any landing fails.
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CANON = os.path.join(HERE, "check-site.py")


def run_one(repo):
    script = os.path.join(repo, ".smoke", "check-site.py")
    if not os.path.isfile(script):
        script = CANON
    p = subprocess.run([sys.executable, script, "--repo", repo, "--json"], capture_output=True, text=True, timeout=300)
    try:
        rep = json.loads(p.stdout)
    except ValueError:
        rep = {"pass": False, "targets": [], "error": (p.stderr or p.stdout)[-500:]}
    rep["exit"] = p.returncode
    rep["repo"] = os.path.basename(os.path.abspath(repo))
    return rep


def cell(rep, kind, check):
    for t in rep.get("targets", []):
        if t["target"].startswith(kind + ":"):
            for c in t["checks"]:
                if c["check"] == check:
                    return "✅" if c["pass"] else "❌"
    return "—"


CHECKS = ["text", "goal", "roadmap", "og", "lang", "assets"]


def table(reports):
    head = "| repo | result | " + " | ".join(CHECKS) + " | failures |"
    lines = [head, "|" + "---|" * (len(CHECKS) + 3)]
    for r in reports:
        fails = ["%s:%s %s" % (t["target"].split(":")[0], c["check"], c["detail"])
                 for t in r.get("targets", []) for c in t["checks"] if not c["pass"]]
        cells = ["%s%s" % (cell(r, "repo", c), cell(r, "live", c)) for c in CHECKS]
        lines.append("| %s | %s | %s | %s |" % (r["repo"], "PASS" if r.get("pass") else "FAIL",
                                               " | ".join(cells), "; ".join(fails) or r.get("error", "")))
    n = sum(1 for r in reports if r.get("pass"))
    lines.append("")
    lines.append("**%d/%d PASS** (each cell: repo tree, then live site)" % (n, len(reports)))
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("repos", nargs="+")
    ap.add_argument("--json")
    ap.add_argument("--md")
    a = ap.parse_args()
    reports = [run_one(r) for r in a.repos]
    md = table(reports)
    print(md)
    if a.json:
        with open(a.json, "w") as f:
            json.dump(reports, f, ensure_ascii=False, indent=2)
    if a.md:
        with open(a.md, "w") as f:
            f.write(md + "\n")
    return 0 if all(r.get("pass") for r in reports) else 1


if __name__ == "__main__":
    sys.exit(main())
