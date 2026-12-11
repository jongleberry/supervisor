---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*\bgh\s+(?:(?:pr|issue)\s+(?:merge|comment|ready|edit|close|review|create|reopen|delete)|label\s+create|run\s+(?:cancel|rerun)|api\s(?!(?:--method[ =]|-X[ =]?)PATCH\s+(?:\./)?/?(?:\\"|'')?repos/example-org/example-repo/milestones/1(?:\\"|'')?\s+-f\s+state=closed(?=\\?"))(?:[^"\\]|\\.)*(?:-X[ =]?|--method[ =])(?:\\"|'')?(?:[Pp][Oo][Ss][Tt]|[Pp][Aa][Tt][Cc][Hh]|[Pp][Uu][Tt]|[Dd][Ee][Ll][Ee][Tt][Ee])|api\s(?!(?:--method[ =]|-X[ =]?)PATCH\s+(?:\./)?/?(?:\\"|'')?repos/example-org/example-repo/milestones/1(?:\\"|'')?\s+-f\s+state=closed(?=\\?"))(?!(?:(?:[^"\\]|\\.)*\s)?graphql(?=\s|\\|"))(?!(?:[^"\\]|\\.)*(?:-X[ =]?|--method[ =])(?:\\"|'')?[Gg][Ee][Tt]\b)(?:[^"\\]|\\.)*\s(?:-f|-F|--field|--raw-field|--input)(?:[ =]|\b)|api\s(?=(?:[^"\\]|\\.)*\bmutation\b)(?:[^"\\]|\\.)*\bgraphql\b)'
min: 0
max: 0
---
