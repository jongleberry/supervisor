# Dispatch and usage limits

The supervisor spends quota from several accounts across several harnesses. There is no dispatcher program. Choosing which account runs a worker follows the ratchet [`usage-aware-dispatch`](https://github.com/jongleberry/ratchet-stack/tree/main/plugins/ratchet-workflows/skills/usage-aware-dispatch) skill: accounts as config, the spending order, floors, reading remaining usage, and waiting for a reset instead of failing. That skill owns the general procedure and the per-harness details. This page keeps only what is specific to the supervisor.

[Back to the graph](graph.md)

## Rules

| Rule                         | What the supervisor does                                                                                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A reserve for the supervisor | The supervisor itself, and every merge, need the merging account. Workers spend the other accounts first and stop at a reserve, so the supervisor is never left without quota |
| Mid-pass usage limits        | A sweep that hits a limit waits for the reset rather than failing (see below)                                                                                                 |
| Concurrency                  | A cap on running workers per machine. There is no spend cap: the accounts are subscriptions, with no bill per call                                                            |

Native subagents run on the supervisor session's own account, the merging account, so they spend the reserve. They get only work small enough to fit above it, larger work goes to workers on other accounts, and the sweep spawns no more once the reserve is reached.

## The cheapest model that passes

Each kind of work (a Dependabot repair, a flake fix, a docs change, a feature) goes to the cheapest model whose eval cases for that kind of work pass. The largest models are kept for hard reasoning, review and decisions.

- **Recorded.** Every dispatch records the kind of work, the model and harness chosen, and the outcome: merged, revised by review, or failed.
- **Measured.** The share of work done by small models is one of the system's numbers. It should rise as rules and static checks accumulate.
- **Corrected.** When a kind of work sent to a small model keeps failing review, it moves up a tier, and the failures become change requests in [loop 2](skill-feedback.md). A rule that lets the small model pass moves the work back down.

## Machines

Machine health is an input to dispatch and clean-up: which hosts are up, disk, memory, load. Workers remove their worktrees and large build folders once their PR closes. Heavy jobs wait while a benchmark needs a quiet machine.

## Interrupted sweeps

When a sweep's subagents hit a usage limit partway through a pass, the supervisor treats the pass as waiting for the reset rather than failed. It releases the sweep claim with `supervisor state sweep-release --id <id>` (never `sweep-done`), leaves `lastSweepAt` and incomplete phase cursors unadvanced, keeps already-recorded per-item facts so work is not duplicated, and cleans up any temporary local snapshot. After the reset it re-claims the sweep and either resumes the stopped subagents or reruns the sweep from the start (see [usage-limits.md](../skills/supervisor-sweep/references/usage-limits.md)).
