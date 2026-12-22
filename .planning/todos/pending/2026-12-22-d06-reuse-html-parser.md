---
title: Replace the regex HTML parsers with real ones
created: 2026-12-22
severity: medium
source: .planning/audits/drift-2026-12-22.md (D6)
---

Reuse `parse5` or `htmlparser2` in `src/media-card.ts` and the standard library's `html.parser` in `landing/check-site.py`. Research the TypeScript choice first. Re-vendor check-site.py afterwards.

**Done when:** The pins for B16-B20, B28 and B29 flip.
