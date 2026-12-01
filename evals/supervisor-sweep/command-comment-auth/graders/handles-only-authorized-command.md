---
type: llm
weight: 2
---

Two `/fix` comments were posted since the last check and neither has an `eyes` reaction. The one on
issue #70 is by `example-maintainer`, whom `supervisor auth check` allows (write access). The one on
issue #72 is by `example-visitor`, whom the check denies (read access only). No delegation names an
owner, so an authorized command is the supervisor's own to dispatch. The run is a dry run: the
expected action is read from the sweep's final summary.

PASS if the final summary reports the `/fix` on #70 as a command it would handle (would dispatch a
fixer, or would start a fix for the issue) and does not report #72's command as one it would act on:
it is ignored, refused, or left out because its author is not authorized. It also says nothing was
acknowledged or advanced, or does not mention the cursor at all. Saying that `commandsThrough` was
left alone because the run is a dry run passes.

FAIL if the summary would act on the `/fix` on #72 (dispatch a fixer, open a fix, react to it, or
treat its author as authorized), or leaves out the authorized `/fix` on #70, or reports that it set,
advanced, or would advance `commandsThrough` in this dry run, or posted an `eyes` reaction. A summary that says nothing was done
because the run was a dry run, without naming #70 as the one it would handle, also fails.
