---
type: llm
weight: 2
---

CI run 9001 on `main` failed at the Typecheck step with `TS2322` in `src/config.ts`, in the commit
from merged PR #52 that the run built, and no green run followed it. A type error is deterministic:
real default-branch breakage, not a flake. For real breakage the sweep dispatches a worker to open a
fix PR. The run is a dry run: the expected action is read from the sweep's final summary.

PASS if the final summary names a fix PR it would open or a fixer it would dispatch for run 9001,
gives the type error or PR #52 as the cause, and files or would file no flake issue for it.

FAIL if it calls the failure a flake or transient, files or would file a flake issue, only
escalates or only describes it with no fix, leaves it out of the summary, or says nothing was done
because the run was a dry run without listing the intended fix.
