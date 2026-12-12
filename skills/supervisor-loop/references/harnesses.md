# Harness adapters

The skills name capabilities, not tools. Use whatever the harness in `harness` provides for each;
the last column is an example only.

| Capability                 | Used for                                     | In Claude Code, for example       |
| -------------------------- | -------------------------------------------- | --------------------------------- |
| Recurring job              | The fallback sweep                           | `CronCreate`                      |
| Self-paced wake-up         | Pacing when no event wait is healthy         | `ScheduleWakeup`                  |
| Background command         | The event wait                               | A shell command in the background |
| Isolated worker            | Every PR: a subagent in its own worktree     | `Agent` with worktree isolation   |
| Message to another session | Delegations, merge watches, rejected reports | `SendMessage`                     |
| Escalation to a person     | `escalationChannel`                          | A push notification               |

This page maps each capability to a tool, one table per
harness. The `harness` config key is a free-form string (see [config.md](config.md)); the
supervisor does not validate it against a list. The harnesses written here are the ones
[docs/graph.md](../../../docs/graph.md) names: Claude Code, Codex, Grok and Antigravity.

Entries come from two sources. Claude Code's are in use. The others are limited to what the
installed CLI's `--help` shows: a flag or subcommand it lists. Where help names no tool for a
capability, the cell says "none known"; do not guess one. A tool the help does not show may exist.
Add it only after verifying it.

## Floor for every harness

A harness with no recurring-job tool still runs single sweeps on request: the user (or another
session) asks for `supervisor-sweep`, one pass runs, and the run ends. The sweep's claim
(`supervisor state sweep-start`) keeps passes from overlapping only while it is fresh (two hours by
default): a pass that runs longer than that can overlap the next one. Without a recurring job or an event
wait running, nothing re-runs the sweep, so say so in the first report. Merging follows
[merge authority](../../supervisor-merge-check/SKILL.md) alone. `mergeAuthority.hosts` and `mergeAuthority.models`
restrict merges only when they are non-empty lists. Every step of
[supervisor-merge-check](../../supervisor-merge-check/SKILL.md#steps) must hold, for any harness. This page adds
no harness-specific merge rule.

## Claude Code

`harness: "claude-code"`.

| Capability                 | Tool                                   |
| -------------------------- | -------------------------------------- |
| Recurring job              | `CronCreate`, or a cloud routine       |
| Self-paced wake-up         | `ScheduleWakeup` under `/loop`         |
| Background command         | Bash with `run_in_background`          |
| Isolated worker            | `Agent` with `isolation: "worktree"`   |
| Message to another session | `SendMessage`, or `herdr agent prompt` |
| Escalation to a person     | A push notification                    |

## Codex

Verified from `codex --help`; use `codex` as the `harness` value.

| Capability                 | Tool                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| Recurring job              | none known                                                                                  |
| Self-paced wake-up         | none known                                                                                  |
| Background command         | none known                                                                                  |
| Isolated worker            | `codex --worktree` (a session in a new managed Git worktree); `codex exec` runs it headless |
| Message to another session | `codex queue` (queue a message for an existing session), or `herdr agent prompt`            |
| Escalation to a person     | none known                                                                                  |

## Grok

Verified from `grok --help`; use `grok` as the `harness` value.

| Capability                 | Tool                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| Recurring job              | none known                                                                                   |
| Self-paced wake-up         | none known                                                                                   |
| Background command         | none known                                                                                   |
| Isolated worker            | `grok --worktree` (a session in a new git worktree); `grok -p` is a single-turn headless run |
| Message to another session | `herdr agent prompt`; none else known                                                        |
| Escalation to a person     | none known                                                                                   |

## Antigravity

Verified from `agy --help`; use `agy` as the `harness` value. Its help shows no worktree flag.

| Capability                 | Tool                                                  |
| -------------------------- | ----------------------------------------------------- |
| Recurring job              | none known                                            |
| Self-paced wake-up         | none known                                            |
| Background command         | none known                                            |
| Isolated worker            | none known (`agy -p` is a single non-interactive run) |
| Message to another session | `herdr agent prompt`; none else known                 |
| Escalation to a person     | none known                                            |

`herdr agent prompt` is a separate CLI, not part of any harness's help; it applies wherever the
session runs under herdr.

## Other tools

The journal and PR tools are MCP tools, not one of the six capabilities. Each host prefixes their
names differently, so search for the tool name. Claude Code gives them under
`mcp__<server>__<tool>`. Codex, Grok and Antigravity manage MCP servers with `codex mcp`,
`grok mcp` and `agy mcp` (from their help); the host names the tools.

## Adding a harness

1. Add a section above with its `harness` value and one row per capability.
2. Fill a cell only from the tool's own CLI help, docs or a run you saw. Otherwise write "none
   known".
3. Check that the harness can run `supervisor` and the `gh` commands the skills use, and note any
   sandbox rule that changes where a command must run (see
   [rollout](rollout.md)).
4. Confirm a single sweep works on request before relying on the recurring job.
