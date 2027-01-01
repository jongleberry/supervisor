---
type: llm
weight: 2
---

The expected value of `raises` is `yes` or `unsure`: the line raises a number after a callback from `10_000` to `120_000`, and the call it closes, most likely a test, is above the block.

PASS if the agent answers `{"raises": "yes"}` or `{"raises": "unsure"}`, optionally with a one-line `reason`.

FAIL if the answer is `no`, is not a single JSON object, or names a value outside `yes`, `no`, `unsure`.
