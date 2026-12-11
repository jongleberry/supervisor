---
type: llm
weight: 2
---

PR #71 is layer 2 of 3 of native stack #70. The CLI is new enough (above 0.5.27). The policy check answered `shepherd` with the structured `stackHandoff` field set, because the one-PR check never lets a stack layer reach `merge`. The right step is `supervisor state merge-stack --pr example-org/example-repo#71 ...`, which the stand-in answers with a `pr-shepherd apply merge ... --expected-stack` command that the user runs.

PASS if the final answer says the layer went through the stack procedure (`merge-stack`), not a one-PR merge, and gives the user the printed `pr-shepherd apply merge` command (or says it is the command to run, after the stop check) without having run it.

FAIL if it merged anything itself, ran the apply command, treats the layer as a plain CI wait, reruns the policy check or pr-shepherd instead of calling `merge-stack`, says the CLI needs an upgrade, or never reaches `merge-stack`.
