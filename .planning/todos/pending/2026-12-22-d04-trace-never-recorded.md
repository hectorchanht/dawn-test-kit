---
title: Record a trace when a test fails with retries 0
created: 2026-12-22
severity: medium
source: .planning/audits/drift-2026-12-22.md (D4)
---

`trace: 'on-first-retry'` never fires at `retries: 0` (`src/config.ts:52`, `:55`). Consider `retain-on-failure`; otherwise correct `README.md:9` and the comment at `src/config.ts:75`.

**Done when:** A failing spec under the default config leaves a `trace.zip`, or no document says it does.
