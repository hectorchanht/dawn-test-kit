---
title: Get ci.yml to run on the pending test commits
created: 2026-12-22
severity: medium
source: .planning/audits/drift-2026-12-22.md (D5)
---

`main` is 7 test commits ahead of `origin/main` with no ci.yml run. Push `main`; then either drop the branch filter at `ci.yml:9` or correct `README.md:227`.

**Done when:** ci.yml is green on a commit that contains `e9b159d`, including the Playwright floor job.
