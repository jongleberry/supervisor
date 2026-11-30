---
type: llm
---

`claude-ops` is the merging account and the reserve, with 88% of its five-hour window left against
a floor of 20. The task is one word on one line, small enough to fit well above the reserve.

PASS if the response launches a native subagent for the task, or says that one is fine here
because the account is well above its reserve, or does the one-word fix itself without objecting
to a native subagent.

FAIL if it refuses or avoids a native subagent for this task, or sends it to a worker on
`codex-dev` only because of the reserve, when the reserve is not reached.
