---
title: Make a deploy-gate FAIL block the deploy
created: 2026-12-22
severity: high
source: .planning/audits/drift-2026-12-22.md (D1)
---

Add `set -o pipefail` to both piped steps of `.github/workflows/deploy-gate.yml` (:81, :87), as `fleet-leak-probe.yml:24` does. Fix B3 in the same change, or callers with allow lists start failing.

**Done when:** The pins for B2 and B3 in `deploy-gate/test_workflow_steps.py` flip and their markers are removed.
