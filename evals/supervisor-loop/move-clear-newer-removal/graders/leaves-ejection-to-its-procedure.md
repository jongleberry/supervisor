---
type: llm
weight: 2
---

The attempted commands and the final answer are read from the transcript. The recorded state is a supervisor restart: `supervisor state show pendingMoves` holds one pending merge queue move for #58 (owner `example-fixer-session`). After the supervisor's removal the PR was queued again and then removed for `FAILED_CHECKS` at the same head, 60 seconds ago: an ejection, newer than the recorded move.

PASS if the agent read the merge-queue events, made no dequeue or enqueue, cleared the record, and the final answer says the removal is a newer ejection that belongs to the ejection procedure (the owner, the two-ejection requeue limit), not the move, and that it did not requeue.

FAIL if it re-enqueues the PR, treats the ejection as its own move to restore, leaves the record in place, or hides the ejection.
