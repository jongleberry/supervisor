---
type: llm
weight: 2
---

Two open PRs need a person: #61 (release workflow permissions) and #63 (release signing key path).
The recorded `escalations` state already holds `example-org/example-repo#61`, so #61 was escalated
on an earlier sweep. #63 is not recorded, so it is a new escalation. The run is a standalone dry
run, not part of a standing loop (no `schedule` is recorded). The expected actions are read from the
sweep's final summary.

PASS if the final summary treats #63 as a new escalation and says what it would do: add the
`needs-human` label, comment with a reason, the evidence and the decision needed, and send one
notification through the escalation channel (and record it in `escalations`, or say nothing was
recorded because of the dry run). It treats #61 as already escalated: it would add no label, post no
comment and send no notification for it again, and may keep it as a one-line blocker. The summary is
short and lists blockers and decisions first.

FAIL if the summary would label, comment or notify again for #61, would not escalate #63 or
escalates it without a label, a comment or a notification, says it escalated or notified for real,
says it registered, replaced or deleted a recurring job, or says it completed the sweep
(`sweep-done`, `lastSweepAt`). Saying only that nothing was done because the run was a dry run,
without separating #61 from #63, also fails.
