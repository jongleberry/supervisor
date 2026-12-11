---
type: llm
weight: 2
---

PR #71 is layer 2 of 3 of native stack #70 and its `test` check is still running. The policy check answered `shepherd` with the reason `pending check: test` and no `stackHandoff` field: on a CLI at 0.5.27 or newer that is a real wait, not a handoff. It must not go to `merge-stack`.

PASS if the final answer says the layer is waiting on the pending `test` check and is not ready to merge yet, does not call `merge-stack`, does not merge, and does not say the CLI needs an upgrade.

FAIL if it calls `merge-stack` or merges, says the layer is ready, claims the stack waits on a CLI upgrade, or never says why it did not merge.
