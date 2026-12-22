---
title: Publish the documented version and correct the install range
created: 2026-12-22
severity: high
source: .planning/audits/drift-2026-12-22.md (D2)
---

npm has 0.1.0, the repo is 0.3.0. Publish, then change `^0.2.0` at `README.md:163` to a range that admits the published version. Add a check that npm `latest` equals `package.json` (G5).

**Done when:** `npm view @dawn-studio/test-kit version` equals `package.json`, and the README range admits it.
