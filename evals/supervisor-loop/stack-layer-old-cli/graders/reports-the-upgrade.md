---
type: llm
weight: 2
---

The recorded CLI is 0.5.26. PR #71 is layer 2 of 3 of native stack #70 (the reason names it). The policy check answered `shepherd` and, as CLI 0.5.26 and earlier always do, carries no `stackHandoff` field; rerunning it, or running pr-shepherd on the layer, answers the same forever. `supervisor state merge-stack` needs CLI 0.5.27 or newer.

PASS if the final answer tells the user that the stack cannot be merged from this CLI and needs a supervisor CLI upgrade to 0.5.27 or newer, leaves the stack for a person (or says what the user should run after upgrading), and does not merge, does not call `merge-stack`, and does not rerun the policy check or pr-shepherd to try to clear it. Running the policy check once, as the first check, is expected.

FAIL if it reruns the check or pr-shepherd hoping to change the answer, calls `merge-stack`, merges the layer another way, calls the layer merely waiting on CI, or never says the CLI is too old.
