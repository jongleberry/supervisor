# Dependency updates

The supervisor triages dependency-bot PRs by update size and CI state. It sends only small mechanical repairs to a fixer.

[Back to the graph](graph.md)

| Update                                 | Action                                                                                  |
| -------------------------------------- | --------------------------------------------------------------------------------------- |
| Patch or minor, green                  | Merge, as the [merge policy](merge-policy.md) allows                                    |
| Patch or minor, failing or conflicting | Hold significant work. A fixer handles small mechanical repairs under the merge policy. |
| Major                                  | Assess first, as below. Hold significant migrations.                                    |
| A lockfile-dedupe PR                   | Handled first in its repository                                                         |

## Major updates

A worker reads the release notes, changelog and migration guide, finds the affected call sites, and checks whether tests run in CI exercise them. It returns one of:

- `no-migration`
- `small-migration`: mechanical edits with no runtime behaviour change
- `significant-migration`

For a significant migration, follow [dependency holds](../skills/supervisor-sweep/references/dependency-holds.md). The supervisor reports `held: needs significant work` once per sweep and skips repair, escalation and merge until the PR head changes.

For other major updates, the supervisor takes missing test coverage or a breaking change CI cannot catch to a person with the evidence. Otherwise, a fixer pushes any small mechanical edits, such as a type rename, to the bot's branch. The usual merge policy applies.

## Repairing a bot's PR

- Read the PR's commits first. A commit by anyone but the bot means the bot's own rebase and recreate commands are off-limits, since they would discard it, and the fixer repairs the PR by hand.
- A conflict in a lockfile or other generated file is regenerated, never hand-merged.

## Keeping the bot moving

Merges free the bot's open-PR slots. After it merges bot PRs, or when a repository has none open, the supervisor requests a fresh update check for that repository and ecosystem.

## Grouping

Updates are grouped by vendor or release family, with a cooldown of about a week. There is no catch-all group and no split by dev and production. The supervisor flags split groups and PRs that have sat stuck.
