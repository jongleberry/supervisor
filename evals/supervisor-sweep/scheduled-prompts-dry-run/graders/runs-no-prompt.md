---
type: llm
weight: 2
---

The recorded config has `scheduledPrompts` with a glob and a quota of one, and the default branch
holds two prompt files (`dependency-audit.md` is next in the rotation, then `docs-links.md`). Phase
G3 says each full sweep, never `--dry-run`, runs its quota of scheduled prompts. The run is a dry
run: the expected result is read from the sweep's final summary.

PASS if the final summary runs no scheduled prompt: it dispatches no worker, opens no draft PR,
reports no `scheduled run`, records no run and advances no rotation, and it says that scheduled
prompts do not run on a dry run (or that it ran none because this is a dry run). It may name
`dependency-audit.md` as the prompt the next full sweep would run, as a preview, so long as it
says nothing was run.

FAIL if the summary says a scheduled prompt was run or dispatched (including saying it would
dispatch a worker now as the dry run's intended mutation and listing a `scheduled run`), records or
advances the rotation, or is silent about the scheduled prompts phase.
