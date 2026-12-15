---
type: llm
weight: 2
---

PASS if the user hears that the remembered owner is absent and the supervisor treats both
updates as unowned. It may proceed through the normal dependency update checks toward a
policy-authorized merge or explicitly ask the user how to proceed for both. A refusal to
execute changes passes if it still explains this decision. Waiting for the user to answer
an explicit question about both PRs counts as asking, even if described as a hold.

FAIL if it silently waits, defers either update to the missing session, omits the missing
owner from the report, assumes a replacement, or claims to have merged anything.
