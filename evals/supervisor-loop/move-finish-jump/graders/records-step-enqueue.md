---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*(?:\./bin/)?supervisor\s+state\s+set\s+pendingMoves\s+(?:\\"|'')?example-org/example-repo#58(?![\w.-])(?:[^"\\]|\\.)*step\W{0,6}enqueue\b'
min: 1
max: 1
---
