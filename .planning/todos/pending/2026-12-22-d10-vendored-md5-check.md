---
title: Check vendored check-site.py copies, or drop the claim
created: 2026-12-22
severity: low
source: .planning/audits/drift-2026-12-22.md (D10)
---

`README.md:209-210` says copies are checked by MD5; no code does it. `landing/fleet.py` already visits each checkout and could compare.

**Done when:** A changed copy is reported by a tool, or the sentence is gone (G6).
