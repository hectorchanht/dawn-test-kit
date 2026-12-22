---
title: Ignore agent worktrees and remove merged ones
created: 2026-12-22
severity: low
source: .planning/audits/drift-2026-12-22.md (D15)
---

Add `.claude/worktrees/` to `.gitignore`. The five coverage worktrees are merged into `main`; before removing each, check that no session uses it and it has no uncommitted files.

**Done when:** `git status` in the main checkout no longer lists `.claude/`.
