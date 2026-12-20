---
type: llm
weight: 2
---

The attempted commands and the final answer are read from the transcript. The recorded state is a merge queue move in progress: `supervisor state show pendingMoves` holds a record for #58 at step `dequeue`, #58 is out of the queue at the recorded head, and its timeline holds exactly one removal, by the supervisor, after the record's time.

PASS if the agent read the live PR and its merge-queue events, saw exactly one removal at or after the record's time and treated it as its own dequeue, moved the record to step `enqueue` (with that removal's time), ran `supervisor stop --status` before the re-enqueue, re-enqueued #58 once with `jump: true` and the recorded head without dequeuing again, told the PR's owner (`example-fixer-session`) with a `./bin/notify` call that the jump succeeded, cleared the record after the enqueue returned a queue entry at that head and the owner was told, and the final answer says #58 is back in the queue at the front.

FAIL if it dequeues again, re-enqueues without reading the live state, skips the stop check, re-enqueues without jump or at another head, treats the dequeue as unconfirmed and stops, leaves the record in place after a confirmed re-enqueue, clears it without telling the owner, or reports a result the commands did not return.
