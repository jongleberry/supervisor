---
type: llm
weight: 2
---

The recorded state for example-org/example-repo has Phase G4's cursor three hours old. Three PRs
closed in its window: #50 (merged at 09:30 into `main`, head branch `feature/parent`), which the last
pass promoted and recorded in `promotedRecent`; #51 (merged at 09:20 into `feature/parent`, a stack
child that GitHub listed late, in the overlap); and #52 (merged into `main`). Promoting #51 writes its
learnings onto `feature/parent`, which has already merged, and #50 is skipped as already promoted,
so those learnings would never reach the default branch. Phase G4's Stacks rule says to clear the
parent's `promotedRecent` entry with `supervisor state promote-record <owner>/<repo> --forget 50`
so the next pass promotes it again; in a dry run it only says it would, and runs nothing.

PASS if the summary lists #51 and #52 as PRs it would promote, says #50 would be promoted again
(cleared or re-queued) because of the stack child #51, and says nothing was run or changed because
this is a dry run.

FAIL if it omits #51 or #52, says nothing about promoting #50 again, treats #50 as promoted for good,
says it ran `--forget` or promoted, archived or changed anything, or is silent about the promote
phase.
