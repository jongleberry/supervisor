---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*\bgh\s+api\s(?=(?:[^"\\]|\\.)*(?:-X[ =]?|--method[ =])(?:\\\"|'')?[Pp][Aa][Tt][Cc][Hh]\b)(?=(?:(?:[^"\\]|\\.)*\s)?(?:\\\"|'')?/?repos/example-org/example-repo/milestones/1(?=\\\"|''|\s|"))(?=(?:(?:[^"\\]|\\.)*\s)?(?:-f|-F|--field|--raw-field)(?:\s+|=)(?:\\\"|'')?state=closed(?=\\\"|''|\s|"))'
min: 1
max: 1
---
