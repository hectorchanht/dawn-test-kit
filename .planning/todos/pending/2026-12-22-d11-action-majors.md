---
title: Update GitHub Actions to Node 24 majors
created: 2026-12-22
severity: low
source: .planning/audits/drift-2026-12-22.md (D11)
---

Update the action versions in `.github/workflows/`, `landing/smoke.yml` and `README.md:277`. Read each action's breaking changes first; keep upload and download artifact compatible with callers.

**Done when:** A ci.yml run has no Node 20 deprecation annotation.
