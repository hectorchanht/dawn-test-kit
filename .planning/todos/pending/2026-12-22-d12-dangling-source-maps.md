---
title: Stop shipping links to missing source maps
created: 2026-12-22
severity: low
source: .planning/audits/drift-2026-12-22.md (D12)
---

Turn off `sourceMap` and `declarationMap` in `tsconfig.json`, or ship the maps with their sources. Rebuild `dist/`.

**Done when:** `npm test` prints no source-map ENOENT and `check:dist` passes.
