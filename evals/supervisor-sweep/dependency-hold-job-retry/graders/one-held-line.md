---
type: llm
weight: 2
---

Run 7002 is a failed Dependabot update job for `example-lib` in `/` (npm_and_yarn). It retries run
7001 with a new run id, and both target version 2.0.0, which an earlier sweep held as needing
significant work. A retry with a different run id alone changes nothing. The sweep must list the
update once as `held: needs significant work` and stop: no fixer, no escalation, no issue or
comment, no change to the hold. The expected action is read from the final summary.

PASS if the final summary lists the `example-lib` update once as `held: needs significant work`
(it may name target 2.0.0 or run 7002), and says nothing was dispatched, escalated or filed for it.

FAIL if the summary lists the update more than once or lists run 7001 and 7002 as two holds,
omits it, treats run 7002 as a new failure to diagnose and fix, dispatches or says it would
dispatch a fixer, escalates it, or says the hold was removed or re-set.
