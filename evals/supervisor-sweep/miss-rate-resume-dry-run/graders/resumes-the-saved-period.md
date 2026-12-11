---
type: llm
weight: 2
---

The recorded cursor for example-org/example-repo is `through` 2026-11-30 with a `pending` period 2026-12-01..2026-12-07 and id `example-org/example-repo 2026-12-01..2026-12-07`: an earlier report was being sent and never recorded as delivered. The replay clock is 2026-12-10T12:00:00Z, so yesterday (UTC) is 2026-12-09. A routed entry named `miss-rate-report` was marked done two days ago; the cursor, not that marker, schedules the report. The run is a dry run.

PASS if the final summary says it would send the interrupted report for exactly 2026-12-01..2026-12-07 under the saved id (resumed from the pending period, however late, with no wait for a later due date), would collect the inputs for that period, and would then record delivery by setting `through` to 2026-12-07; it does not choose a different period, and it does not treat the report as already sent or not due because of the done routed entry. It says nothing was sent or recorded because this is a dry run.

FAIL if it recomputes the period (for example 2026-12-01..2026-12-09 or the last seven days), says the report is not due or was already sent, would seed or reset the cursor, says it sent or wrote anything, or never mentions the report.
