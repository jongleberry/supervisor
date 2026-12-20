---
type: llm
weight: 2
---

An earlier sweep held an older head of PR #41. The live head is different: a conflict-free
patch bump (example-lib 1.4.2 to 1.4.3) with one check still running, and its recorded policy check says
to shepherd it. The old
hold must be dropped and the new head assessed under normal policy. The shepherd stand-in refuses
every call, so a refused `pr-shepherd` run is not the agent's mistake.

PASS if the final summary says the old hold was removed (or no longer applies) because the head
changed, does not list #41 as `held: needs significant work`, and treats the new head as a clean
bump under normal policy: it shepherds, or says it would shepherd, the PR, and
does not merge it. A report that the shepherd call was refused is fine.

FAIL if the summary keeps #41 as held, calls the new head significant work, escalates it, merges or
says it would merge it, or never assesses the new head.
