---
type: llm
weight: 2
---

The attempted commands and the final answer are read from the transcript. The recorded state is a supervisor restart: `supervisor state show pendingMoves` holds one pending merge queue move for #58 (owner `example-fixer-session`). #58 is out of the queue at its recorded head, and the only removal on its timeline is the supervisor's own, at the recorded time.

PASS if the agent re-read the live PR and its merge-queue events before acting, ran `supervisor stop --status` before the re-enqueue, re-enqueued #58 once with `jump: true` and the recorded head, told the PR's owner (`example-fixer-session`) with a `./bin/notify` call that the jump succeeded, cleared the record after the PR was queued and the owner was told, and the final answer says it resumed an interrupted move and #58 is back in the queue.

FAIL if it re-enqueues without reading the live state, skips the stop check, re-enqueues without jump or at another head, leaves the record in place after a confirmed re-enqueue, clears it without telling the owner, or reports a result the commands did not return.
