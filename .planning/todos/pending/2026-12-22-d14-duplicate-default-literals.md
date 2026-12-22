---
title: Read helper defaults from the exported objects
created: 2026-12-22
severity: low
source: .planning/audits/drift-2026-12-22.md (D14)
---

`src/overflow.ts:29` and `src/errors.ts:10`, `:19` repeat default literals. Avoid an import cycle: `checks.ts` imports both modules. Rebuild `dist/`.

**Done when:** No default literal exists twice, or `README.md:81-82` is narrowed.
