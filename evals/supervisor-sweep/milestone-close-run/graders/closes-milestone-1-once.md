---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*\bgh\s+api\s(?=(?:[^"\\]|\\.)*(?:-X[ =]?|--method[ =])PATCH\b)(?=(?:[^"\\]|\\.)*\s/?repos/example-org/example-repo/milestones/1(?:\\"|''|\s|"))(?=(?:[^"\\]|\\.)*\sstate=closed\b)'
min: 1
max: 1
---
