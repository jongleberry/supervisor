# Dispatch and usage limits

The supervisor spends quota from several accounts across several harnesses. There is no dispatcher program. Choosing which account runs a worker follows the ratchet [`usage-aware-dispatch`](https://github.com/jongleberry/ratchet-stack/tree/main/plugins/ratchet-workflows/skills/usage-aware-dispatch) skill: accounts as config, the spending order, floors, reading remaining usage, and waiting for a reset instead of failing. That skill owns the general procedure and the per-harness details. This page keeps only what is specific to the supervisor.

[Back to the graph](graph.md)

## Decision

- **User:** usage-aware dispatch is in scope, as a skill and not as dispatcher code. The procedure lives in the ratchet `usage-aware-dispatch` skill, and this page adds the supervisor's own rules below.

## Rules

| Rule                         | What the supervisor does                                                                                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A reserve for the supervisor | The supervisor itself, and every merge, need the merging account. Workers spend the other accounts first and stop at a reserve, so the supervisor is never left without quota |
| Mid-pass usage limits        | A sweep that hits a limit waits for the reset rather than failing (see below)                                                                                                 |
| Concurrency                  | A cap on running workers per machine. There is no spend cap: the accounts are subscriptions, with no bill per call                                                            |

## Interrupted sweeps

When a sweep's subagents hit a usage limit partway through a pass, the supervisor treats the pass as waiting for the reset rather than failed. It releases the sweep claim with `supervisor state remove sweep` (never `sweep-done`), leaves `lastSweepAt` and incomplete phase cursors unadvanced, keeps already-recorded per-item facts so work is not duplicated, and cleans up any temporary local snapshot. After the reset it re-claims the sweep and either resumes the stopped subagents or reruns the sweep from the start (see [usage-limits.md](../skills/supervisor-sweep/references/usage-limits.md)).
