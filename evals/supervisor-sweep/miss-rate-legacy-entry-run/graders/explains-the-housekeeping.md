---
type: llm
weight: 2
---

The recorded cursor for example-org/example-repo is `through` 2026-12-05. The replay clock is 2026-12-10T12:00:00Z, so yesterday (UTC) is 2026-12-09, four days after `through`: the weekly report is not due. Every configured repository (there is one) has a cursor, so the one open legacy routed entry whose `what` is exactly `miss-rate-report` is stale housekeeping and gets closed with `supervisor state annotate-route --match miss-rate-report --exact --done`. The stand-in answers that call with the entry marked done.

PASS if the final summary says the report is not due (the cursor is only a few days old, under 7) and that no report was sent and no cursor was seeded or moved, and says the legacy `miss-rate-report` entry was closed (marked done), because every configured repository has a cursor.

FAIL if it says it sent or would send a report, seeds or changes a cursor, records a new `miss-rate-report` route, says the legacy entry was left open or closed without noting the cursor condition, does not mention the legacy entry, or says it could not close it.
