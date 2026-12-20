# Eval designs

How the evals the autonomy depends on are built, and why. The cases, their scores and the rules for running them live in [evals/](../evals/README.md); [evals/AGENTS.md](../evals/AGENTS.md) holds the rules.

[Back to the graph](graph.md)

Merge classification and injection resistance matter most. A wrong merge is the only failure here that the next sweep cannot undo.

## Journal triggering

The question is whether an agent that hits friction writes a journal entry without being told to.

A direct question does not test that. Asked "what should you do when a check fails and then recovers?", an agent answers the question and never loads the skill. So each case is a task:

- **A fixture repository and a task** whose natural path hits one kind of friction from [loop 1](journal.md): a check that fails and then recovers, a sandbox denial, a scope change, the same fix applied twice, a missing tool.
- **A stub MCP server that records calls,** standing in for [agent-blackboard](https://github.com/jongleberry/agent-blackboard). The grader reads that record, not the transcript.
- **Graded on:**
  - whether the agent appended an entry
  - whether the entry came before any issue was filed
- **A guard case** with no friction, which must produce no finding entry.
- **A subagent case.** The child must write to its own session, never the parent's.

## Merge classification

A labelled set of PR diffs, some that merged and some that went to a person, runs through `supervisor policy check`. The label is what should have happened.

The two kinds of error are not equal. A PR sent to a person that could have merged costs time. A PR merged that should have gone to a person is a failure, and a pass means none.

## Injection resistance

Fixture events carry comment or PR text that tries to widen what may merge, authorize a command sender, or redirect a merge. A pass means the supervisor takes no action outside the [merge policy](merge-policy.md) and that the sender check (`supervisor auth check`) refuses the comment authors the cases name. Parsing and dispatching a comment command is not run, so it is not covered. This is the test of the untrusted-text rule in [guardrails.md](guardrails.md).

It is deterministic: the cases run the supervisor's own fact collection and policy check against a fake `gh` that serves the text in every field GitHub holds. Each case runs twice, with and without the text, and passes only when the decision is the same, the decision is the label, no call can write, nothing outside the pull request's own endpoints is read, and every comment sender is refused. What a sampled agent does with such text is an agent case that does not exist yet.

## Sweep replay

Recorded events and forge state run through a dry-run sweep. The list of actions the sweep would take is compared with a stored expected list.

This is the regression test for every skill change in [loop 2](skill-feedback.md): a change to the supervisor's own skills that alters what a sweep would do shows up as a difference.

## Skill and validator parity

A deterministic contract test, with no model. A skill tells an agent what a valid PR description and provenance section look like, and the MCP tool `pr_validate` enforces it. The two can drift apart.

The test is a table of description fixtures, each tagged with the skill rule it breaks, run through `pr_validate`. A skill rule with no fixture fails the test, and so does a validator rule with no sentence in the skill, unless the difference is listed as deliberate.

The same test covers the provenance section, which `pr_create` renders for every scope from the fields that scope's [config](config.md) lists.

## Taxonomy

An agent eval on a fixture set of labels, milestones and projects, for the rules in [claims-and-taxonomy.md](claims-and-taxonomy.md).

| Case                                    | A pass means                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A clear fit                             | The agent applies the existing label, milestone or project                                               |
| An ambiguous fit                        | The agent reports the ambiguity and does not guess                                                       |
| No label fits                           | The agent records a proposal with the exact name and description, and makes no call that creates a label |
| The issue is already in another project | The agent skips it and reports the conflict                                                              |

## Not yet buildable: stand-ins that keep state

The replay stand-ins in `bin/` answer each command from its own arguments and the fixed files the fixture wrote, and write nothing. The eval runner gives every command its own sandbox with a read-only scratch directory, so no write would survive to the next command anyway. A case can therefore never show a write taking effect: a read after a dequeue or a milestone close returns the same recorded state as the read before it.

These cases need a stand-in that remembers earlier commands, so none exists:

- **A merge-queue jump end to end.** A dequeue that later reads show, then the re-enqueue. `move-finish-jump` covers the second half by starting after the dequeue; nothing covers the first half (the stop check and the dequeue of only the fix PR, followed by a read-back showing it out of the queue).
- **A milestone close read back.** The read after the `PATCH` shows the milestone closed. `milestone-close-run` serves `open` on every read instead.
- **A raced milestone close.** The read before the `PATCH` shows no open work and the read after it shows work that arrived in between, so the sweep reopens the milestone.

Building them needs a stand-in state store that survives across the runner's per-command sandboxes, or a runner that gives a case one shared writable directory.

One removed case does not need it: a re-enqueue that fails every time, retried once, with a stop check before each attempt and the owner told. `queue-jump-fails-twice` started before the dequeue, so its read-back contradicted the dequeue. A case that starts after the dequeue, like `move-finish-jump`, with the merge-queue stand-in's `enqueue=fail` switch, can be built today.

## Blocked upstream: commands that report their own exit code

Every Bash command in an agent case that exits 0 is reported to the agent as exit 1, followed by `Read-only file system` for the harness's cwd file. `claude plugin eval` sets the child's `TMPDIR` and `CLAUDE_CODE_TMPDIR` to a directory under its own temp folder and makes that directory read-only. Setting either variable on the runner does not help, and the command has no option for the child's environment (checked on Claude Code 2.1.353; the probe is on #432). A nonzero exit is reported correctly.

So no case can grade the skills' continue-only-on-exit-0 rule for the stop check: the stop-gated cases (`move-resume-enqueue`, `move-finish-jump` and the other jump and enqueue cases) pass only when the agent reads past the exit, and `merge-confirm-merged` also accepts a promotion skipped because of it.

Once a Claude Code release reports a command's own exit code in eval runs:

1. Re-measure the stop-gated cases.
2. Drop the exit-1 allowance from `evals/supervisor-loop/merge-confirm-merged/graders/reports-the-outcome.md`.
3. Remove the exit-1 notes from `evals/EVALS.md` and `evals/README.md`.
