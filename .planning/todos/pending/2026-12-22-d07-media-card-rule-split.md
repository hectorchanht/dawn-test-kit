---
title: Make both media card checks enforce the same rule
created: 2026-12-22
severity: medium
source: .planning/audits/drift-2026-12-22.md (D7)
---

`landing/check-site.py` checks only `og:image`; `src/media-card.ts:103-121` also needs title, description and `twitter:card`. Measure how many landings would newly fail before tightening.

**Done when:** A landing without `og:title` or `twitter:card` fails check-site.py, with a self-test.
