# Harness adapters

The skills name six capabilities, not tools (see
[Capabilities](../SKILL.md#capabilities)). This page maps each capability to a tool, one table per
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
(`supervisor state sweep-start`) keeps passes from overlapping. Without a recurring job or an event
wait running, nothing re-runs the sweep, so say so in the first report. Merging stays with an
attended Claude Code session (see
[merge authority](merge-authority.md)); other harnesses run workers and sweeps.

## Claude Code

`harness: "claude-code"`.

| Capability                 | Tool                                                                    |
| -------------------------- | ----------------------------------------------------------------------- |
| Recurring job              | `CronCreate`, or a cloud routine                                        |
| Self-paced wake-up         | `ScheduleWakeup` under `/loop`                                          |
| Background command         | Bash with `run_in_background`                                           |
| Isolated worker            | `Agent` with `isolation: "worktree"`                                    |
| Message to another session | `SendMessage`, or `herdr agent prompt`                                  |
| Escalation to a person     | A push notification                                                     |
| Journal and PR tools       | The MCP tools, under the prefix the host gives them (search for a name) |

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
| Journal and PR tools       | MCP servers (`codex mcp`); the host names the tools                                         |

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
| Journal and PR tools       | MCP servers (`grok mcp`); the host names the tools                                           |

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
| Journal and PR tools       | MCP servers (`agy mcp`); the host names the tools     |

`herdr agent prompt` is a separate CLI, not part of any harness's help; it applies wherever the
session runs under herdr.

## Adding a harness

1. Add a section above with its `harness` value and one row per capability.
2. Fill a cell only from the tool's own CLI help, docs or a run you saw. Otherwise write "none
   known".
3. Check that the harness can run `supervisor` and the `gh` commands the skills use, and note any
   sandbox rule that changes where a command must run (see
   [rollout](rollout.md)).
4. Confirm a single sweep works on request before relying on the recurring job.
