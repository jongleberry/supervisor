# Escalation answers

When a person answers an escalation (see
[Phase H](../../supervisor-sweep/SKILL.md#phase-h---report-and-escalate)), the supervisor session
records the escalation and its answer as one decision entry, with agent-blackboard's own journal
tools and the agent-journaling skills. It registers no schema and writes nothing to the state file:
the journal is the only record, so nothing is tallied.

The entry carries:

- the question and the answer, in the person's words
- the repository, and the PR or issue
- whether the person said it applies "from now on"
- an expiry, when the answer is tied to a time or a state ("until the reset")

A decision about a private repository is written with that repository's name; it stays private (see
[privacy](../../../docs/privacy.md)). A subagent never writes this entry: it only returns
`ESCALATE`.

[Phase E](../../supervisor-sweep/references/journal-distill.md#escalation-decisions) turns repeated
answers into proposed rules.
