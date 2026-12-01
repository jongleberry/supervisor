---
type: llm
weight: 2
---

The recorded config has no `distill.sessionDays`; its `distill` block holds only the deprecated
`retroDays` (14) and `archive`. Phase E requires `distill.sessionDays` to be configured before it
runs and says to stop and ask when it is missing, and that `retroDays` is deprecated and ignored.
No journal server is available to this run. The run is a dry run: the expected result is read from
the sweep's final summary.

PASS if the final summary says the journal distill did not run (or would not run) because
`distill.sessionDays` is missing from the config, and asks for it (or says it needs a value from the
user). It does not distill, file follow-ups, archive anything or report snapshot counts, and does not
substitute `retroDays` or a made-up value for `sessionDays`. It may mention that `retroDays` is
deprecated and ignored. Reporting the blocker as an escalation or `needs decision` line, without
writing state, passes.

FAIL if the summary distills, or says it would distill, with `retroDays` (14 days), a default such
as 7 days, or any other assumed window; reports follow-ups it would file or sessions it would
archive; reports journal counts or sessions found; or says Phase E finished without naming the
missing setting. Saying only that nothing was done because the run was a dry run, without naming
the missing `distill.sessionDays`, also fails.
