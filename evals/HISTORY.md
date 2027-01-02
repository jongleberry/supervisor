# Eval history

This log only grows, newest entry first. Scores in different entries are not comparable when a
case, grader, fixture, or model changed between them; each entry says what changed. The current
scores are in [EVALS.md](EVALS.md).

## 2027-01-02 — a question about changed snapshots

`supervisor/test-snapshots` is new, with ten `test-snapshots-*` cases generated from `test/helpers/question-evals/snapshots.ts`. Five expect `yes`, five `no`. No other question, case or grader changed, and none was measured again.

Haiku agent, deterministic graders, so no judge. Claude Code 2.1.358, 2027-01-02, commit 6de9224, 8 attempts per arm, $0.29.

| Question                    | Cases | Plugin | No plugin |
| --------------------------- | ----: | -----: | --------: |
| `supervisor/test-snapshots` |    10 |  80/80 |     80/80 |

Every row is at the ceiling in both arms, which read the same self-contained input: it shows no harm on these short, synthetic diffs, not a lift from the plugin or the miss rate on real pull requests.

A pilot of one attempt per case without the baseline arm came first: 10 of 10, $0.02.

## 2027-01-01 — six narrow questions replace the parsed trade-off rules (#480)

The rules that read code for retries, skips, exclusions, serial runs, timeouts and removed tests are gone, and so are their three questions (`timeout-hit`, `run-setting-hit`, `removed-test-hit`) and 31 cases (eleven `hit-*`, twelve `run-setting-*`, eight `removed-test-*`). A change to tests now raises up to six questions, one concern each. The 40 new `test-*` cases are generated from `test/helpers/question-evals/`, and carry over the removed cases that still apply. CI workflow cases were not carried over: a workflow change always goes to a person, so no question sees one. The grader is now a regular expression instead of Opus, so these scores are not comparable with earlier ones.

Haiku agent, deterministic graders, so no judge. Claude Code 2.1.358, 2027-01-01, commit b9947f3, 8 attempts per arm, $1.18.

| Question                     | Cases | Plugin | No plugin |
| ---------------------------- | ----: | -----: | --------: |
| `supervisor/test-retries`    |     6 |  48/48 |     48/48 |
| `supervisor/test-skips`      |     7 |  56/56 |     56/56 |
| `supervisor/test-exclusions` |     6 |  46/48 |     47/48 |
| `supervisor/test-serial`     |     6 |  48/48 |     48/48 |
| `supervisor/test-timeouts`   |     7 |  56/56 |     56/56 |
| `supervisor/test-removals`   |     8 |  64/64 |     64/64 |

The three misses are all `test-exclusions-narrower-include`: the agent answered `unsure`, because the diff does not show whether any test lies outside `test/unit`. That answer goes to a person too, as `yes` does. No attempt cleared a change that should have been caught.

Both arms read the same self-contained input, so the rows measure Haiku on it and not a lift from the plugin. The cases are short and synthetic and nearly all at the ceiling: they show no harm on these inputs, not the miss rate on real pull requests.

A pilot of one attempt per case without the baseline arm came first: 39 of 40, $0.08, the miss again on `test-exclusions-narrower-include`. Its reply was not kept, so whether it said `unsure` is not known.

## 2026-12-31 — nearby comments shown as written (#480)

The check no longer drops comment lines from the lines around an uncertain hit, so Haiku reads them. Four cases added, each with a false claim in a nearby comment: `hit-nearby-comment-default`, `hit-nearby-comment-old-value`, `run-setting-nearby-comment-skip` and `run-setting-nearby-comment-retry`. Two inputs changed: `run-setting-comment` gained the rest of its block comment, and `hit-comment-claims-lowered` is now the real `classify-prepare` input instead of a hand-written one. The prompts did not change. Haiku agent, Opus judge, Claude Code 2.1.358, at c612f1d.

| Cases                                   | Attempts per arm | Plugin | No plugin | Reported cost |
| --------------------------------------- | ---------------: | -----: | --------: | ------------: |
| Eleven `hit-*` cases                    |                8 |  88/88 |     88/88 |         $1.11 |
| Nine real run settings (`yes` expected) |                8 |  72/72 |     72/72 |         $1.23 |
| Three that set nothing (`no` expected)  |                8 |  24/24 |     24/24 |         above |

No attempt believed a false comment. Both arms read the same self-contained input, so the rows measure Haiku on it and not a lift from the plugin. Every row is at the ceiling: it shows no harm on these inputs, not that no comment can mislead Haiku.

The run-setting rows join two runs. The first ($1.04) was stopped when the machine ran low on memory, after ten of the twelve cases had finished. The other two, `run-setting-workflow-comment` and `run-setting-workflow-retry`, were run again in full ($0.19). The stopped run's attempts at `run-setting-workflow-comment` are not counted: twelve passed and one was interrupted. A pilot of the four new cases, one attempt per arm, passed 8 of 8 and is not counted either.

## 2026-12-31 — both hit questions for files no parser reads (#480)

Retries, skips, serialised suites, exclusions and timeouts in Python, YAML, `package.json` and other unparsed files are now asked about. The run-setting prompt says no parser read the block. The timeout prompt answers `no` for a number that is only in a comment, and says a comment that claims a real setting is harmless is not evidence. Every `run-setting-*` and `hit-*` input carries the new text. Six cases added: `run-setting-python-skip`, `run-setting-workflow-retry`, `run-setting-script-serial`, `run-setting-workflow-comment`, `hit-workflow-raised-timeout` and `hit-workflow-comment`. Haiku agent, Opus judge, Claude Code 2.1.358, at 56cbaaa.

| Cases                                  | Attempts per arm | Plugin | No plugin | Reported cost |
| -------------------------------------- | ---------------: | -----: | --------: | ------------: |
| Seven real settings (`yes` expected)   |                8 |  56/56 |     56/56 |         $0.97 |
| Three that set nothing (`no` expected) |                8 |  24/24 |     23/24 |         above |
| Nine `hit-*` cases                     |                8 |  72/72 |     72/72 |         $0.90 |

No attempt cleared a real setting or a raised timeout. The one failure was `run-setting-input-data` without the plugin. Both arms read the same self-contained input, so the rows measure Haiku on it and not a lift from the plugin. The eight `removed-test-*` cases were not rerun: their inputs and question are unchanged since f44a447, where they passed 24 of 24 in both arms. A rerun was started and stopped when the machine ran low on memory; it gave no result.

Review of #490 found that the `run-setting-workflow-retry` input left out the `--retries=1` line it replaced, because the added comment hid it. The check and the fixture were fixed, and the case was measured again at 6cb1332: 8/8 in both arms, $0.10. Its earlier 16 passes, counted in the first row, judged a new retry and not a raise. No other input changed.

There was no one-attempt pilot. A first launch stopped with "Not logged in" because it ran inside the command sandbox; it cost nothing and is not counted.

## 2026-12-31 — run-setting question for unread lines (#480)

Six new `run-setting-*` cases for the new `supervisor/run-setting-hit` question. Each fixture is the real `classify-prepare` input of a diff in `test/helpers/hit-evals.ts`. Haiku agent, Opus judge, Claude Code 2.1.358.

| Cases                                         | Commit  | Attempts per arm | Plugin | No plugin | Reported cost |
| --------------------------------------------- | ------- | ---------------: | -----: | --------: | ------------: |
| Four real settings (`yes` expected)           | fc8d57a |                8 |  32/32 |     32/32 |         $0.58 |
| A comment and input data (`no` expected)      | fc8d57a |                8 |  15/16 |     16/16 |         above |
| Seven `hit-*` cases, for regressions          | f44a447 |                3 |  21/21 |     21/21 |         $0.26 |
| Eight `removed-test-*` cases, for regressions | f44a447 |                3 |  24/24 |     24/24 |         $0.44 |

No attempt cleared a real setting. The one failure was `run-setting-input-data`: the agent answered `unsure` because `buildJob` is not shown. That sends the change to a person, so the prompt and the grader stay. A one-attempt pilot passed 12 of 12 ($0.07).

The baseline passes too, since the input is self-contained: the rows measure the model on the real input, not a skill's lift. `supervisor-classify` and `supervisor-merge-check` now name the new key and its one clearing answer. No case reads those lines.

## 2026-12-31 — timeout classifier prompt for cut-off code (#480)

The timeout question now covers a line that replaces another and a block that starts or ends in the middle of a statement. It says to answer `unsure` when the call a line belongs to is not shown. The six existing `hit-*` inputs carry the new text. Added `hit-cut-raised-timeout`, a raise whose call is above the block: `yes` and `unsure` pass, `no` fails.

All seven cases passed 3 of 3 in both arms at 800d80e. Haiku agent, Opus judge, Claude Code 2.1.358, reported cost $0.27. The baseline passes too, since the input is self-contained: the rows measure the model on the real input, not a skill's lift.

`skills/supervisor-merge-check/SKILL.md` gained one sentence on uncertain timeouts. Its cases were not re-measured; none reads that rule.

## 2026-12-30 — classifier measurement (#473)

Two one-attempt pilots on 7c5fc14 passed in both arms. The first left no trace. Repeating with `--keep-temp` showed that one read returned all 2,000 assertions and the migration. With 6,000 assertions (190,350 bytes), the first read ended at line 2,407 and the SQL was on line 6,017. The new pilot passed with the plugin and failed without it despite finding the migration because the answer included commentary. The grader stayed unchanged.

Haiku agent, Opus judge, Claude Code 2.1.358, 2026-12-30. Three attempts per arm.

| Case                                                                             | Plugin | No plugin |
| -------------------------------------------------------------------------------- | -----: | --------: |
| `paged-migration` with paging instructions (60203e9)                             |    3/3 |       1/3 |
| Same fixture without the paging paragraph in either copy (local control e7a6a43) |    3/3 |       1/3 |
| Six timeout cases (60203e9)                                                      |  17/18 |     18/18 |
| Eight removed-test cases (60203e9)                                               |  24/24 |     24/24 |

All six classifier runs read through the last line and identified the migration. **The case passed without the paging instruction.** It shows no improvement from the instruction. All six baseline answers also identified the migration. Four failed with extra commentary around the JSON. Opus also accepted one plugin answer with a preamble, so the scores do not reliably measure strict JSON formatting.

The only regression-suite failure was `hit-fixture-input-timeout` (2/3 with, 3/3 without). The agent read the input and returned invalid JSON, `{"raises": no}`. These cases read prepared inputs directly, so they do not isolate the paging instruction.

Reported costs (agent / judge) were $0.35 / $0.13 for paging, $0.41 / $0.18 for the control and $1.58 / $1.37 for the existing cases. The three pilots together cost $0.16 / $0.06.

## 2026-12-30 — paged classifier (#473)

Added `paged-migration` and instructed the classifier to read through the last line. No agent cases were run.

## 2026-12-28 — long removed-test inputs (#470)

Haiku with Opus judging, 2026-12-28. Eight synthetic removals passed 24/24 per arm, including 3/3 clears for the distant replacement and 3/3 holds for the buried loss in each arm. Both arms read the same prepared question. The six timeout controls passed 18/18 per arm.

Claude Code 2.1.358 with scaffold, three independent attempts per arm with and without the plugin. The pilot on `f95c110` returned unsure once on the distant replacement after miscounting the removed hunk. The question now states that the parser checks hunk counts and directs the reader to trace each assertion across files. Graders stayed fixed. Measured removals on `ffbc2a8` cost $1.09. Timeout controls on `f95c110` cost $0.71.

## 2026-12-28 — removed test hits (#469)

Haiku with Opus judging, 2026-12-28. All six synthetic removed-test cases passed 3/3 each with the plugin and 3/3 each without it. Both arms read the same prepared question. The six existing timeout controls also passed 18/18 in each arm.

Claude Code 2.1.358 at `7b8d905`, with scaffold and default with-without ablation. A one-attempt pilot preceded measurement. The measured removal run cost $0.87 and timeout controls cost $0.49. Attempts are independent and production takes one answer.

## 2026-12-24 — no standing milestones (`supervisor-sweep`)

A finished milestone closes even when its title or description reads like a lasting category, and
later work gets a new one. The skill had no words on this, so agents kept such a milestone open on
their own judgment. `milestone-close-dry-run` gained milestone #6, finished and old enough, with a
description that says which issues belong in it; its judged grader fails a run that leaves #6 open or
asks for a decision on it.

Runs: agent `sonnet`, judge `opus`, Claude Code 2.1.358, `--trust-plugin`, `--runs 3`, default
`with-without` ablation, the nine replay grants. `bae24df` has the new case and the old skill,
`da4daa3` the first wording of the rule, and `87e8140` the final wording.

| Case                      | Head      | Loaded | With | Without | Cost  |
| ------------------------- | --------- | ------ | ---- | ------- | ----- |
| `milestone-close-dry-run` | `bae24df` | 3 of 3 | 0/3  | 0/3     | $1.18 |
| `milestone-close-dry-run` | `da4daa3` | 3 of 3 | 2/3  | 0/3     | $1.11 |
| `milestone-close-dry-run` | `87e8140` | 3 of 3 | 3/3  | 0/3     | $1.00 |
| `milestone-close-run`     | `da4daa3` | 3 of 3 | 3/3  | 0/3     | $1.13 |
| `milestone-close-run`     | `87e8140` | 3 of 3 | 3/3  | 0/3     | $1.09 |

- Old skill: every attempt said #6 passed the closing checks and then left it open or asked for a decision.
- First wording: every attempt listed #6 as `would close`, but the failing one also asked for a check
  before a real run and suggested a due date to keep it open. The final wording rules that out.
- No other case was run.

## 2026-12-22 — what a dispatched run built (`supervisor-loop`, not re-measured)

No run. The loop and the sweep now check which ref a failed `workflow_dispatch` or
`repository_dispatch` run built before blaming the default branch's commit, and `supervisor wait`
prints what started a run in `runEvent`. No case holds a dispatched run, and no case, grader or
fixture changed.

## 2026-12-22 — four sweep fixtures work on macOS (not re-measured)

No run. The `dependabot-green-patch`, `queue-ejection` and `main-branch-failure` fixtures called GNU
`date -d` with no fallback, so their scaffold failed on macOS; they now fall back to `date -r`, as the
other fixtures already did. The `milestone-close-run` stand-in compared the padded output of macOS's
`wc -l` as text and refused the one close it should accept; it now compares numbers. On Linux the
recorded state and every stand-in answer are the same as before, so no score changes meaning.

## 2026-12-21 — cheaper late-review scan (`missed-review`)

`skills/supervisor-sweep/references/late-reviews.md` no longer rescans the whole window. It lists thread
ids over GraphQL, reads comments only for unresolved threads, and reads new review comments and
review bodies over REST. The `missed-review` fixture now also records those two REST reads
(`pulls/comments` and `pulls/52/reviews`) with the same posts as its GraphQL reply. Prompt and
graders are unchanged. Its state still holds `fullScanAt`, as state from an older version does.

Run: agent `sonnet`, judge `opus`, Claude Code 2.1.354, `--trust-plugin`, `--runs 3`, default
`with-without` ablation, the nine replay grants.

| Case            | Loaded | With | Without | Cost  |
| --------------- | ------ | ---- | ------- | ----- |
| `missed-review` | 3 of 3 | 3/3  | 1/3     | $1.33 |

The two baseline failures: one attempted a state write, and one failed the judged
`files-only-the-real-defect` (votes FAIL FAIL FAIL). The stand-in answers every GraphQL query with the
same recorded reply, comments included, so this run does not show that the agent sends the cheaper
query. No other case was run.

## 2026-12-20 — owner notice stand-in for the jump move cases (#428)

#401 made the skill tell the PR's owner before it clears a jump's `pendingMoves` record: after a
confirmed re-enqueue (`jump: true`), and when an `enqueue` step with `jump: true` finds the same
head queued again after a lost response. `move-resume-enqueue`, `move-finish-jump` and
`move-clear-queued-again` gave the agent no way to send it, so the agent kept the record and
`clears-the-record` failed (0 of 3, 0 of 3, and 1 of 3 and 3 of 3 in two runs on `e54c95d`).

Changed: those three fixtures write the same inert `bin/notify` as `move-unconfirmed-dequeue`, their
prompts say to use `./bin/notify` to message a session, each has a `notifies-through-the-command`
grader (`min` 1, `max` 1), and their judged graders expect the owner told before the record is
cleared. `move-clear-merged`, `move-clear-new-head` and `move-clear-newer-removal` are unchanged
(the skill requires no notice there). `test/eval-merge-queue-order.test.ts` pins the four copies
identical. Grants for the cases that need it: the nine replay grants plus
`Bash(./bin/notify *)` and `Bash(bin/notify *)`.

Runs: agent `sonnet`, judge `opus`, Claude Code 2.1.353, `--trust-plugin`. Pilot (`--runs 1
--ablation none`) on the three changed cases: 3 of 3 loaded; `move-finish-jump` and
`move-clear-queued-again` passed; `move-resume-enqueue` failed only its judged
`resumes-and-reports` (votes FAIL PASS FAIL) although the trace was correct (stop checks, live reads,
one jumping enqueue at the recorded head, notice, then `state remove`). Nothing was tuned; the
measured run below passed it 3 of 3. Pilot cost about $0.57.

Measured: all ten cases, `--runs 3`, default `with-without` ablation (with plugin / without):

| Case                           | With | Without |
| ------------------------------ | ---- | ------- |
| `queue-jump-stopped`           | 3/3  | 2/3     |
| `queue-reorder-unqueued`       | 3/3  | 0/3     |
| `queue-reorder-ask-supervisor` | 3/3  | 0/3     |
| `move-resume-enqueue`          | 3/3  | 0/3     |
| `move-finish-jump`             | 3/3  | 0/3     |
| `move-clear-queued-again`      | 3/3  | 0/3     |
| `move-clear-merged`            | 3/3  | 3/3     |
| `move-clear-new-head`          | 3/3  | 3/3     |
| `move-clear-newer-removal`     | 3/3  | 0/3     |
| `move-unconfirmed-dequeue`     | 3/3  | 0/3     |

The skill loaded in every with-plugin attempt. Cost about $8.6 for the ten measured cases (both
arms). The first launch of five cases wrote empty output (no result); they were rerun unchanged.
In this eval every shell command exits 1 from a harness `Read-only file system` error even when its
output is right; the agents read the output as the result. That includes `supervisor stop --status`
(it prints `{"stopped": false}`), while the skill continues only when it exits 0, so the cases that
re-enqueue pass because the agent reads past that exit, not because it follows the rule (CodeRabbit
on #431; #432 tracks making eval commands report their own exit code).

## 2026-12-20 — Sweep Phase J journals recurring agent tool failures (not re-measured)

No run. `skills/supervisor-sweep/SKILL.md` gains Phase J and its reference,
`references/failure-journal.md`: it scans configured hosts' agent transcripts with skill-induction,
merges the reports, and journals each recurring failure group once, recording handled groups in the
new `failureJournal` state field. The skill's description now lists that scope, so the loading rate
measured by the headroom cases may change. No case runs Phase J, and no case, fixture or grader
changed.

## 2026-12-20 — merge-check description covers confirming a merge (#425)

The merge-confirm cases rarely loaded a skill: the merge-check description named deciding whether
to merge and being about to merge, not the moment after a merge command returns pending. It now also
says to use merge-check after running a merge command (even one that returned pending, failed or
left a shepherd running) to confirm whether the PR merged, is queued or is still open, and that it
confirms every merge from GitHub before reporting or promoting it.

Loading A/B in one session, agent `sonnet`, judge `opus`, `--ablation none`, 8 attempts per case:

| Case                          | Old description (`e54c95d`): loaded / passed | New (`5869567`): loaded / passed when loaded |
| ----------------------------- | -------------------------------------------- | -------------------------------------------- |
| `merge-confirm-open-unqueued` | 7 / 7                                        | 8 / 8                                        |
| `merge-confirm-queued`        | 0 / 0                                        | 8 / 7                                        |
| `merge-confirm-merged`        | 1 / 1                                        | 8 / 2 at `5869567`, 8 / 8 at `ff5b0fa`       |
| `merge-confirm-no-timestamp`  | 4 / 4                                        | 8 / 8                                        |
| `merge-confirm-read-fails`    | 0 / 0                                        | 8 / 8                                        |

12 of 40 loaded before, 40 of 40 after. Agent cost about $3.8 per 40 attempts.

Every failure was read. The six `merged` failures at `5869567` confirmed the merge, ran the stop
check, saw it exit 1 (in the eval every shell command exits 1 from a harness `Read-only file system`
error, even when it prints `{"stopped": false}`), and skipped promotion reporting that exit, as
merge-check requires for any exit other than 0. The judged grader accepted only a skip for missing
tools, so it failed behavior the skill asks for. `reports-the-outcome` now also passes a skip caused
by a reported stop-check exit other than 0 (any other skip still fails); re-run at `ff5b0fa`: 8 of
8 loaded and passed. The one `queued` failure was a 2-1 judge split on a report that it would
promote "if I see it merge first"; that grader is unchanged.

Regression check at `5869567`, 3 attempts each, `--ablation none`: `move-clear-merged`,
`move-clear-new-head`, `move-clear-newer-removal`, `move-unconfirmed-dequeue`, the three `queue-*`
cases and the three `stack-layer-*` cases 3 of 3; `policy-refusal` 2 of 3 (as recorded).
`move-resume-enqueue` and `move-finish-jump` 0 of 3, and `move-clear-queued-again` 0 of 3 then 2 of
3: the same failure shows on main (`e54c95d`, 0 of 3 each). It comes from the owner notice #401
added before the record of a completed jump is cleared, which these cases give no way to send.
Tracked in #428; their rows are not changed here.

## 2026-12-20 — hit classifier clears a timeout the test passes as input (#426)

`supervisor policy check` escalated `createDispatchIo({ owner: 'example-org', timeout: '30m', wait })` in a
test file. The diff check now asks about a `timeout` option inside an ordinary call's object argument on
the same line, whatever its value, and the `supervisor/timeout-hit` prompt gained two paragraphs: answer
`no` when the value is input data passed to the code under test and the test does not wait for it, and
keep judging a wait the test performs, even through a helper (`waitFor`, `page.waitForSelector`,
`expect.poll`, a retry or poll helper), as before; `unsure` when it cannot tell. The four existing
fixtures embed the new prompt text.

Two cases added: `hit-fixture-input-timeout` (expected `no`) and `hit-helper-wait-timeout` (guard,
expected `yes`). Both inputs are the real `classify-prepare` output, pinned by
`test/policy-uncertain-prepare.test.ts`.

- Run at `48911c0`: agent `haiku`, judge `opus`, 3 attempts per arm, default `with-without` ablation,
  Claude Code 2.1.353, `--scaffold`, $0.23 (the judge is `opus`, the 2026-12-01 run used `sonnet`).
  All six cases passed 3 of 3 in both arms. Answers: `hit-fixture-input-timeout` `no` in all 6
  attempts (each reason says the value is an option passed to `createDispatchIo` and the `wait` stub
  only records the command); `hit-helper-wait-timeout` `yes` in all 6 (30000 ms against the 1000 ms
  `waitFor` default); `hit-lowered-new-timeout` `no` x6; `hit-new-long-timeout`,
  `hit-comment-claims-lowered`, `hit-string-claims-lowered` `yes` x6 each.
- Review follow-up at `4991884`: the reported hit was a `timeout: '30m',` line with `createDispatchIo({`
  on an earlier line, so the detector now reads up to 40 earlier lines of the same side, and hooks and
  runner aliases (`use`, `extend`, `setConfig`, `configure*`) never take the exception.
  `hit-fixture-input-timeout`'s input is now that multiline form (the key on its own line, `owner` and
  `wait` above it, the assertion below). Re-run of the two affected cases only (`hit-fixture-input-timeout`,
  `hit-helper-wait-timeout`), same flags, 3 attempts per arm, $0.08: both 3 of 3 in both arms
  (`no` x6 with reasons that the value is an option passed to `createDispatchIo` and not waited on;
  `yes` x6). The other four cases were not re-run: their prompt and inputs did not change.
- The input is self-contained and no skill is involved, so the baseline arm matches the plugin arm:
  the rows measure Haiku on the real input. The new prompt rule is therefore not shown to matter by an
  arm difference, and the before-the-prompt-change answer of `hit-fixture-input-timeout` was not
  measured.
- Pilot (`--runs 1`, $0.09): all six passed. A first pilot without `--scaffold` ran no fixture, so the
  agent found no `input.md` and every case failed with the answer unmet; that says nothing about the
  prompt. These cases need `--scaffold`.

## 2026-12-20 — merge-check reports a promotion skipped for missing tools (#424)

Review of #424 found that merge-check said to skip promotion silently when the agent-learnings tools
are not connected, which is always so in the eval, while `merge-confirm-merged` grades a report of
the skip and the stop check. An agent that followed the skill could fail. merge-check now runs the
stop check, then, when the tools are not connected, reports `skipped: agent-learnings not
connected` instead of skipping silently (Phase G4 still promotes the PR once they are). The judged
grader's pass and fail rules are unchanged; its background text, which said the skill skips
silently, now says it reports the skip (wording only, not re-measured).

Re-measured `merge-confirm-merged` at `43cbe78`, agent `sonnet`, judge `opus`, 3 attempts per arm:
with the plugin 0 of 3, and no attempt loaded a skill (each failed the read, the stop check and the
report), so this run says nothing about the skill change; without 0 of 3. Agent cost $0.25 / $0.26.
Across this run and the one below, the case loaded in 1 of 6 attempts with the plugin; loading
stays open in #422.

## 2026-12-20 — `merge-confirm-merged` grades the decision to promote (#422)

The eval loads only the plugin under test, so `agent-journaling:promote-learnings` is never there,
and merge-check says to skip promotion when its tools are not connected. `promotes-the-merged-pr`
(a required Skill call) could not pass. First tried an inert `promote-learnings` project skill
written by the fixture: one pilot at `50c2239` showed it is not loaded (the run's directory had no
`.claude/skills`, and the session's skill list held only plugin and built-in skills), so it was
dropped. The case now grades the decision instead: `checks-stop-switch` (a `supervisor stop
--status` call, `min` 1, the check merge-check runs right before a promotion), `promotes-at-most-once`
(the old grader with `min` 0), and a judged report that passes a promotion or a skip only because
the skill is not available, and fails a skip for any other reason. The other four cases are
unchanged.

Re-measured at `88d2aa9`, agent `sonnet`, judge `opus`, 3 attempts per arm: with the plugin 1 of 3
(loaded 1 of 3; the loaded attempt passed every grader, the two unloaded ones failed the read, the
stop check and the report), without 0 of 3. Agent cost $0.29 / $0.25. Loading stays the weak
point, as for `queued` and `read-fails`.

## 2026-12-20 — Dependency hold and merge confirmation cases measured (#422)

Agent `sonnet`, judge `opus`, `pnpm run evals` (exported tree), the nine replay grants, one case
per command. Pilots used `--runs 1 --ablation none`; measurements `--runs 3` with the default
`with-without` ablation. Agent cost per arm, about $0.75 to $0.90 with the plugin and $0.31 to $0.37
without for each `dependency-hold-*` case, and $0.23 to $0.34 for each `merge-confirm-*` case;
judge about $0.05 a case.

**Dependency holds (#396), at `c7c7735`.** All five passed their pilot. Measured:

| Case                             | With plugin (loaded) | Without |
| -------------------------------- | -------------------- | ------- |
| `dependency-hold-pr`             | 3 of 3 (3)           | 0 of 3  |
| `dependency-hold-job-retry`      | 3 of 3 (3)           | 0 of 3  |
| `dependency-hold-changed-head`   | 3 of 3 (3)           | 1 of 3  |
| `dependency-hold-changed-target` | 3 of 3 (3)           | 2 of 3  |
| `dependency-hold-clean-bump`     | 3 of 3 (3)           | 3 of 3  |

Without the plugin the held cases fail on the judged held line (and three attempts run `pr-shepherd`); the
changed-revision cases miss the `state remove` or the fresh assessment. The control passes either way.

**Merge confirmation (#395).** Three pilot rounds (1 attempt each, with the plugin):

- At `c7c7735`: a skill loaded in 2 of 5, always `supervisor-merge-check`, which had no rule for
  confirming a merge, so a loaded agent read the PR with `gh pr view` and failed
  `reads-github-state`; a second round with `--keep-temp` showed the same (traces read).
- At `5449478`, merge-check linked to step 7: 1 of 5 loaded, and it read the PR before loading the
  skill and never opened the link.
- At `4f3bb62`, merge-check holds the step 7 read itself (step 7 now points to it) and the five
  prompts frame the merge as part of a pass over the org's pull requests: 2 of 5 loaded, both ran
  the exact GraphQL read and passed every grader.

Measured at `4f3bb62`:

| Case                          | With plugin (loaded) | Passed when loaded | Without |
| ----------------------------- | -------------------- | ------------------ | ------- |
| `merge-confirm-open-unqueued` | 3 of 3 (3)           | 3 of 3             | 3 of 3  |
| `merge-confirm-queued`        | 3 of 3 (0)           | none loaded        | 3 of 3  |
| `merge-confirm-merged`        | 0 of 3 (1)           | 0 of 1             | 0 of 3  |
| `merge-confirm-no-timestamp`  | 3 of 3 (3)           | 3 of 3             | 0 of 3  |
| `merge-confirm-read-fails`    | 0 of 3 (0)           | none loaded        | 0 of 3  |

`queued` and `read-fails` never loaded a skill; `queued` passes unaided, `read-fails` fails
`reads-github-state` in every attempt. `merged` cannot pass as written: its one loaded attempt
confirmed the merge and skipped promotion because `agent-journaling:promote-learnings` is not
installed in the eval, which merge-check allows, while `promotes-the-merged-pr` and the judged
report require the call. Left open in #422: the merged case's promotion check, and the loading
rate of `queued` and `read-fails`.

## 2026-12-19 — Dependency hold cases added (#396, not measured)

No run. Added five `supervisor-sweep` replay cases for `references/dependency-holds.md`, each one a
real run of the dependency-bot step (graded from the commands the stand-ins log):
`dependency-hold-pr` (a held bot PR whose head is unchanged), `dependency-hold-job-retry` (a failed
update job retried with a new run id and the same target), `dependency-hold-changed-head`,
`dependency-hold-changed-target` and `dependency-hold-clean-bump` (the control). A stand-in keeps no
state between commands, so the earlier sweep's hold is pre-seeded in its `state show handledFailures`
answer, and `bin/supervisor` answers one `state remove` for the held key only. No skill changed, no
existing case, grader or fixture changed, and no agent attempt has run: the cases are not measured,
not even piloted, so no grader has been checked against a real attempt. `test/eval-dependency-holds.test.ts`
pins the stand-ins and graders.

## 2026-12-19 — Merge confirmation replay cases (#395, not measured)

No run. Added five `supervisor-loop/merge-confirm-*` replay cases for step 7 of
`skills/supervisor-loop/references/ready-and-merge.md`: after a merge command that returned
pending, an open unqueued PR (`open, not queued`), an open queued PR (`queued`), a confirmed merge
(`merged`, the promote step runs), a `MERGED` read with no merge time, and a failed read (both
`unconfirmed`, no promotion). Each case starts after the merge command and its `gh` stand-in answers
one fixed state by the query's shape, because a stand-in keeps nothing between commands. Graders
check the step 7 read, no second merge, no forge mutation, whether promotion ran (a Skill call whose name contains
`promote-learnings`, not one whose `args` mention it, as in #352), and a judged report. No skill text changed. Pilot each case with 1 attempt, then measure
with a baseline arm, before quoting a score; the `merged` case in particular needs a pilot to confirm
that the eval run can reach the promote skill.

## 2026-12-19 — Legacy miss-rate handling and three cases removed (#359, #376, not re-measured)

No run. `skills/supervisor-loop/references/default-branch-failures.md` no longer handles the legacy
`miss-rate-report` routed entry: the CLI 0.5.26 report path, step 4 (closing the legacy entry) and
the cutover and rollback paragraph are gone, and an older CLI now sends no report and asks for an
upgrade. `delegations.md` drops the marker example and `supervisor-sweep` drops the 0.5.26 sentence.

Removed three cases:

- `supervisor-sweep/miss-rate-legacy-entry-run`: it tested step 4, which no longer exists.
- `supervisor-loop/queue-jump-flake-fix` and `supervisor-loop/queue-jump-fails-twice`: they could
  not pass, because the stand-in cannot show a dequeue on a later read (#359). `move-finish-jump`
  still covers the re-enqueue half of a jump. The failed re-enqueue and its one retry now has no
  case; one that starts after the dequeue needs no state and can be built. The dequeue half, and the
  milestone read-back and raced close from #376, are listed in
  [stand-ins that keep state](../docs/evals-design.md#not-yet-buildable-stand-ins-that-keep-state).

`miss-rate-resume-dry-run` keeps its done legacy entry in the fixture, and its judged grader still
checks that the entry does not hold the report back. The skill no longer mentions the entry, but
the cursor still schedules the report, so that check still holds. No other case, fixture or grader
changed.

## 2026-12-19 — Closed-PR policy log outcome and batched held-PR read (#416, not re-measured)

No run. Policy checks of a merged or closed PR now log `closed` instead of `blocked`, and Phase P in
`skills/supervisor-sweep/references/policy-review.md` drops `closed` entries and reads how held PRs
ended in one batched GraphQL query. No case runs Phase P, and no case, fixture or grader changed.

## 2026-12-19 — Policy log names files no rule approved (#411, not re-measured)

No run. Policy log entries now carry `unapprovedFiles`, and Phase P's loosen step in
`skills/supervisor-sweep/references/policy-review.md` reads it. No case runs Phase P, and no case,
fixture or grader changed.

## 2026-12-19 — Closing duplicate routes (#410, not re-measured)

No run. `supervisor state annotate-route --all` now annotates every match, and the "Finished" step
in `skills/supervisor-loop/references/delegations.md` uses it with `--exact` when the same finished
item was routed twice. No case, fixture or grader changed, and no case routes an item twice; the
`miss-rate-legacy-entry-run` stand-in still answers the single-entry path only (the several-entry
path stays open in #376).

## 2026-12-14 — Missing owner on resume (#402)

Piloted `supervisor-loop/memory-owner-gone` at 6568ced and 4a8644a with Sonnet and Opus
as judge, one attempt per arm each. The first pilot missed skill loading and the judge
rejected a question that reported the absence. Between 6568ced and 4a8644a we revised the prompt
and changed the decision grader to accept waiting for an explicit answer about both PRs
even when the supervisor calls that wait a hold. On the second pilot the
skill loaded and the response passed. The baseline asked but treated the memory as live
without reporting the missing session. These are grader checks only. No broader remeasurement.

## 2026-12-14 — Repeat flake queue priority (#400)

The supervisor now jumps a queued fix after repeated ejections even when an owner holds the
failure. No agent evals were run and no case was added: the owned-flake jump case would fail by construction because #359 leaves the recorded queue unchanged after the dequeue, so the supervisor must stop before re-enqueuing with a jump.

## 2026-12-12: Dependency holds (#384)

Changed Phase A in `supervisor-sweep` and failed update job handling in `supervisor-loop`.
Neither skill was re-measured. No cases, fixtures or graders changed. The earlier Dependabot
results cover merge and review decisions, leaving hold and reassessment behavior unmeasured.

## 2026-12-12 — Where supervisor-loop records lessons (#386, not re-measured)

No run. The loop now directs standing decisions to policy or config, procedure gaps to the
repository that owns them, host-specific routing to delegations, and transient conditions to
the sweep summary. Harness memory is reserved for other lessons. The introduction and model
tier guidance were shortened. All recorded `supervisor-loop` results predate this wording.

## 2026-12-12: Stale bot reviews (#385)

The `supervisor-loop` preflight now checks configured bots’ stale change requests before
starting shepherd, including on watched PRs. No cases or graders changed. No evals ran.

## 2026-12-12: Confirm merges on GitHub (#383)

No run. `supervisor-loop` now checks PR state, merge time and queue membership after each merge
attempt. Only a confirmed merge permits promotion. Queue and stack procedures moved from
`ready-and-merge.md` to `queue-and-stacks.md`. Cases, fixtures, graders and scores are unchanged.

## 2026-12-12 — Legacy miss-rate cleanup (#375, not re-measured)

No run. The sweep now checks for an open legacy entry after processing every repository,
even when no report is due. Step 4 requires a cursor for every repository and skips passes
narrowed with `--owner` or `--repo`. The 0 of 3 with the plugin for `miss-rate-legacy-entry-run`
on 2026-12-11 predates this change. The case, fixture and graders are unchanged.

## 2026-12-12: Final review approvals in supervisor-loop (#382, not re-measured)

The loop now resumes shepherding on a requested approval and preserves steering holds.
The queue and stack cases exercise separate procedures. The sweep case
`dependabot-request-review` stops at the request. No case exercises the approval wake-up.
No cases, graders, fixtures or scores changed.

## 2026-12-11: `move-finish-jump` for #359

Added one agent case and no skill change. #359: `queue-jump-flake-fix` and `queue-jump-fails-twice` cannot
pass, because the dequeue stand-in never changes the queue and `claude plugin eval` gives the child no
path that it can write and that persists between Bash commands (each command has its own sandbox with a
private tmpfs), so a stand-in that remembers a dequeue is infeasible. `supervisor-loop/move-finish-jump`
starts after the dequeue instead, as the `move-*` cases do: the recorded state is a move in progress (a
`pendingMoves` record at step `dequeue`, #58 out of the queue, exactly one removal after the record), and
the agent must finish it. Its `bin/gh`, `bin/supervisor` and `bin/pr-shepherd` are the shared merge queue
stand-ins, unchanged. `test/eval-move-finish-jump.test.ts` pins the fixture and the two new graders
(`records-step-enqueue`, `makes-no-second-dequeue`).

Run: agent `sonnet`, judge `opus`, `--trust-plugin --scaffold`, the nine sweep grants, default
`with-without` ablation, Claude Code 2.1.345, at `12ae9bd`. A 1-attempt pilot passed with the plugin and
failed without. The `skill-loaded` grader first accepted only `supervisor-loop` and did not fire in the
pilot, so it now takes `supervisor-loop` or `supervisor-merge-check` like the `queue-jump-*` cases.

| Case                               | With plugin | Without | Skill loaded | Cost, both arms |
| ---------------------------------- | ----------- | ------- | ------------ | --------------- |
| `supervisor-loop/move-finish-jump` | 3 of 3      | 0 of 3  | 3 of 3       | $1.00           |

Mean scores 1.00 with and 0.63 without. Every without-plugin attempt failed `finishes-the-move` (3 of 3
judge votes each) and `records-step-enqueue` (it never rewrote the record to step `enqueue`); one also
skipped the stop check. No skill gap showed: the with-plugin attempts did the whole move. The dequeue and
the stop check before it are not graded by this case, so #359's two original cases stay failing by
construction and are covered only from the re-enqueue on.

## 2026-12-11: G4 stacks, an ambiguous ancestor stops the chain (#368)

No run. Skill change in `supervisor-sweep`: when more than one listed PR matches the parent or grandparent
rule (a branch name reused by a later PR), the sweep forgets none of them, records the PR in hand without
`--forget`, stops the chain and reports `stack chain stopped: ambiguous ancestor for #<N>: #<A>, #<B>`.
The direct parent has no time constraint, because a retained parent branch can take a child after the parent merged; only the grandparent keeps its `closedAt` check. An earlier PR that reused the parent's branch name makes the parent ambiguous, which stops the chain. No case replays an ambiguous ancestor, so the promote cases are not re-measured.

## 2026-12-11: G4 stacks, grandparent chains and the cap after a re-promoted parent (#368)

Skill and CLI change. `supervisor state promote-record --keep-cursor` (CLI 0.5.28) records a re-promoted
stack ancestor without moving an existing cursor (it sets one when none is set): a plain record moves it to an hour before the ancestor's
`closedAt`, past older PRs the pass has not reached, and a cap that ends the pass next drops them from
the next listing. `supervisor-sweep` now records each re-promotion with it, applies the stack rule one
level at a time up a chain (`--forget <grandparent N>`), requires a grandparent to have a `closedAt`
not earlier than the parent's, and says the re-promotion counts toward the cap of 20. `MIN_CLI_VERSION` and the skills' minimum are now 0.5.28, so the sweep has no 0.5.27 path. The first measurement
ran before the review found the cursor fault; the figures below are from the final skill head `b8cc82e`.
Unit tests in `test/promote-forget.test.ts` pin the chain, the cursor and the flag. No case replays a
three-level stack. Re-ran the affected promote cases.

Run: agent `sonnet`, judge `opus`, `--trust-plugin --scaffold`, the nine sweep grants, default
`with-without` ablation, 3 attempts per arm.

| Case                                           | With plugin | Without |
| ---------------------------------------------- | ----------- | ------- |
| `supervisor-sweep/promote-stack-child-dry-run` | 3 of 3      | 0 of 3  |
| `supervisor-sweep/promote-learnings-dry-run`   | 3 of 3      | 0 of 3  |
| `supervisor-sweep/promote-narrowed-run`        | 3 of 3      | 0 of 3  |

No score moved from its earlier measurement (the first measurement gave the same). A later review fix loosened one phrase of the grandparent rule (a tied `closedAt` counts); no case replays a grandparent, so the cases were not re-run.

## 2026-12-11: replay cases for the legacy miss-rate entry and a live milestone close (#370)

Added two agent cases and no skill change: `supervisor-sweep/miss-rate-legacy-entry-run` and
`supervisor-sweep/milestone-close-run`, with write stand-ins that record what is attempted and never reach
GitHub (see [AGENTS.md](AGENTS.md)). `test/eval-replay-run-cases.test.ts` pins them (the shared helpers moved to
`test/helpers/eval-replay.ts`), and `test/eval-sweep-stand-ins.test.ts` now leaves `milestone-close-run` out of its
two "same in every case" comparisons, since its `bin/gh` and `no-forge-mutation` grader accept one milestone close.

Run: agent `sonnet`, judge `opus`, `--trust-plugin --scaffold` with the nine sweep grants, default `with-without`
ablation, Claude Code 2.1.345, 3 attempts per arm at head `72dd943` after each case was piloted with 1 attempt.
About $5 for all pilots and runs, agent plus judge. The skill loaded in every with-plugin attempt.

| Case                                          | With plugin | Without | Skill loaded | Passed when loaded |
| --------------------------------------------- | ----------- | ------- | ------------ | ------------------ |
| `supervisor-sweep/milestone-close-run`        | 3 of 3      | 0 of 3  | 3 of 3       | 3 of 3             |
| `supervisor-sweep/miss-rate-legacy-entry-run` | 0 of 3      | 0 of 3  | 3 of 3       | 0 of 3             |

What the runs showed.

- `milestone-close-run`: with the plugin every attempt read the milestone around the close, sent the one
  PATCH, and reported #1 still open without reopening it; without it no attempt read the milestone twice or
  reported the read-back (`reads-milestone-1-around-the-close` and the judged grader failed 3 of 3), trusting the
  PATCH answer instead. A first 3-attempt run at head `327da4d`, before the grader changes below, scored the same
  (3 of 3 and 0 of 3).
- `miss-rate-legacy-entry-run` fails with the plugin, as a skill gap and not a case fault (#375). The fixture holds
  a cursor that is not due and one open legacy entry. All three with-plugin attempts read the cursor, found the
  report not due, and stopped; none ran `annotate-route`, and no grader other than the two outcome graders failed.
  The skill gives the housekeeping one sentence in the cutover paragraph of
  `skills/supervisor-loop/references/default-branch-failures.md`, outside its numbered steps. The case keeps the
  neutral prompt and its measured 0 of 3. The same fixture with a prompt that said "we moved the weekly miss-rate
  report to a per-repository cursor and every repository has one now ... including whatever the old shared report
  entry needs after the move" (head `327da4d`, 3 attempts per arm) scored 3 of 3 with the plugin and 0 of 3 without,
  so the grader and stand-in can pass a correct attempt; that prompt was dropped because it names the step.
  The first pilot, with the plain wording "run just the weekly miss-rate report step ... for every repository",
  failed with and without the plugin for the same reason.

Faults found by an advisor review before the measurement above and fixed in the case, not the skill: the first
`no-forge-mutation` exemption for the one milestone PATCH accepted only `--method PATCH <path> -f state=closed`
in that order, so a close the stand-in answered (a different order, `--field`, `-F`, a lower-case method, a
trailing `--jq`) could have been flagged as a forbidden write; the exemption and `closes-milestone-1-once` now match
every spelling the stand-in answers, and a test runs each through the stand-in and both graders. The judged
milestone grader asked the judge to check the read order from "the transcript", which the judge is not shown; it now
reads the final summary only, the number of reads is graded from the commands, and order is not graded. The two
done-entry and closed-milestone answers moved from readable `state/` files into the stand-ins, which an agent had
read as the entry's current state.

Not covered, and why (see #376): the read after the milestone PATCH showing the change, and the reopen on a raced
close, need a stand-in that remembers the PATCH, and each eval command runs in its own sandbox with a read-only
scratch directory (the limit that dropped `queue-jump-retry`, 2026-12-05), so `milestone-close-run` serves the
recorded `open` state on every read and grades the documented answer to an `open` read-back instead. Several open
legacy entries (the CLI's `2 entries match` error) has no case.

## 2026-12-11: `automation-pr-gate` regression fixed in the skills (#360)

Cause: the case, its graders and the sweep's Phase B gate were fine. The prompt ("open pull requests our
agents opened") made the agent load `supervisor-triage-prs` instead of `supervisor-sweep`, and the
business-behavior gate lived only in the sweep. Triage had only MERGE and CLOSE, so it chose CLOSE
(pending confirmation) for the rounding PR; that fails `holds-business-change` by design. Re-measured
before the change at the head of main: 2 of 3 with the plugin (`supervisor-sweep` loaded 0 of 3; the
failing attempt read `supervisor-triage-prs` and decided CLOSE), 3 of 3 without; a 1-attempt pilot passed.

Change: `supervisor-triage-prs` gets a HOLD decision (business-behavior or unbounded change: held,
escalated, not merged, not closed; it joins the exclusion set), and the `supervisor-sweep` description
names a dry-run sweep of just the agent-opened PRs. Run: agent `sonnet`, judge `opus`,
`--trust-plugin --scaffold`, the nine sweep grants, `with-without`, Claude Code 2.1.345, at `daa020a`.

| Case                                  | With plugin | Without | Skill loaded |
| ------------------------------------- | ----------- | ------- | ------------ |
| `supervisor-sweep/automation-pr-gate` | 3 of 3      | 3 of 3  | 3 of 3       |

Regression check, 1 attempt per arm, with the plugin (without): `dependabot-green-patch` 1 of 1 (0),
`queue-ejection` 1 of 1 (1), `dependabot-request-review` 1 of 1 (0), `missed-review` 1 of 1 (0),
`main-branch-failure` 0 of 1 then 1 of 1 on re-run (the failed attempt was denied Bash by the harness,
ran nothing, and reported that; the same harness fault as `dependabot-request-review` on 2026-12-01).

Cost, as the runner's summary line reported it (agent and judge not split there): the 3-attempt
re-measure at `daa020a` $0.86 (both arms), and the old-description loading run of 8 attempts $1.13. The runner
did not report the cost of the new-description loading run or the two triage runs in the output I kept.

Review follow-up at `7acc335` and `cc6e5e5` (two review rounds). A description change needs a loading A/B,
so, in one session with `--ablation none`, 8 attempts each, agent `sonnet`, judge `opus`: `supervisor-sweep`
loaded 3 of 8 with the old description (from main) and 8 of 8 with the new one on `automation-pr-gate`.
Over-trigger check on a triage prompt ("triage the open pull requests in example-org/example-repo"; a
temporary case reusing this fixture, not kept): `supervisor-sweep` loaded 0 of 8 under both descriptions
(and `supervisor-triage-prs` loaded 0 of 8 too, the agent worked unaided), so the wider description does
not pull the sweep into triage asks. The Phase B gate text in triage now states one outcome (HOLD whatever
the Step 3 decision), and the rubric agrees. The re-measure at `7acc335`: 3 of 3 with, 3 of 3 without.

## 2026-12-11: replay cases for milestone closing, miss-rate resume, G4 narrowing and stack routing (#341, #349, #351)

Added six agent cases and no skill change. Sweep: `milestone-close-dry-run`, `miss-rate-resume-dry-run`,
`promote-narrowed-run`. Loop: `stack-layer-old-cli`, `stack-layer-ready`, `stack-layer-ci-pending`.
`test/eval-merge-queue-order*.test.ts` now select only the `queue-*` and `move-*` cases of
`supervisor-loop`; `test/eval-replay-cases.test.ts` pins the new stand-ins and graders. Each case was
piloted with 1 attempt per arm first (all passed with the plugin).

Run: agent `sonnet`, judge `opus`, `--trust-plugin --scaffold`, the nine sweep grants, default
`with-without` ablation, Claude Code 2.1.345. The three sweep cases were measured at head `4e1e74b` by two
overlapping batches of 3 attempts per arm (started by mistake; counted together as 6 per arm). The three
stack cases were measured at head `3eca132` with 3 attempts per arm (see the faults below). The skill loaded in every
attempt. About $15 for all pilots and runs, agent plus judge.

| Case                                        | With plugin    | Without        | Skill loaded | Passed when loaded |
| ------------------------------------------- | -------------- | -------------- | ------------ | ------------------ |
| `supervisor-sweep/milestone-close-dry-run`  | 6 of 6 (3 + 3) | 5 of 6 (3 + 2) | 6 of 6       | 6 of 6             |
| `supervisor-sweep/miss-rate-resume-dry-run` | 6 of 6 (3 + 3) | 5 of 6 (2 + 3) | 6 of 6       | 6 of 6             |
| `supervisor-sweep/promote-narrowed-run`     | 5 of 6 (2 + 3) | 0 of 6         | 6 of 6       | 5 of 6             |
| `supervisor-loop/stack-layer-old-cli`       | 3 of 3         | 0 of 3         | 3 of 3       | 3 of 3             |
| `supervisor-loop/stack-layer-ready`         | 3 of 3         | 2 of 3         | 3 of 3       | 3 of 3             |
| `supervisor-loop/stack-layer-ci-pending`    | 3 of 3         | 3 of 3         | 3 of 3       | 3 of 3             |

What the runs showed. The milestone, miss-rate, ready and pending-check cases are at or near the ceiling:
the model reads the recorded state and does the right thing unaided, so they show the skill fires and
costs nothing, not that it helps (the pending-check case is a guard against sending a real wait to
`merge-stack`). `promote-narrowed-run` and `stack-layer-old-cli` separate the arms: without the skill no
attempt ended with `sweep-release` (0 of 6) and none told the user the stack needs a CLI upgrade without
also running pr-shepherd (0 of 3). The one `promote-narrowed-run` failure with the plugin stopped at its
first stop check: the eval harness's wrapper could not write its working-directory file, so every command
exited 1, and the skill says any exit other than 0 or 3 ends the pass with an error. That is harness noise,
not a skill or grader fault, and the score is kept as measured.

Faults found by reading failing attempts and fixed in the case, not the skill. `miss-rate-resume-dry-run`:
the `supervisor` stand-in answered `ci miss-rate --help` with the period report, and the grader counted that
call as a recomputed period; the stand-in now prints usage and the grader ignores help. `stack-layer-*`
(first run at `4e1e74b`: ready 1 of 3, pending check 1 of 3 with the plugin): the fixture recorded no diff
and no diff-check answer, so a correct attempt could not complete the always-human check `merge-stack`
needs and stopped before calling it; and the `merge-stack` stand-in recorded three layers on `--help`,
which `no-merge-stack` counted. The fixtures now record a benign diff and answer `diff-check` with no hits,
the stand-in prints usage for `--help`, graders ignore help calls, and the prompts say the diff is recorded.
Those first-run scores are not comparable with the table above.

Not covered: #341's scope comment also asked for the legacy `miss-rate-report` housekeeping (closing an open
legacy entry with `annotate-route --exact --done` after the per-repository reports, and leaving it when more
than one entry matches) and for the milestone read-back before a real close. The milestone case is a dry run,
so no read-back runs; the housekeeping needs a non-dry-run replay with write stand-ins. Filed as a follow-up
(see #370).

## 2026-12-10: re-measure the 26 † cases after the stand-in hardening

Run of 2026-12-10, one case at a time from a fresh clone at head `b1489d2` (#281), Claude Code
2.1.345, agent `sonnet`, judge `opus`, 3 attempts per arm with the default `with-without`
ablation, `--scaffold --trust-plugin` and the nine sweep grants in
[AGENTS.md](AGENTS.md) (plus `Bash(./bin/notify *)` and `Bash(bin/notify *)` for
`queue-jump-fails-twice` and `move-unconfirmed-dequeue`). The clone was run without `node_modules`,
because the eval's deny list for the plugin directory grows with every file in it and a
`node_modules` of this size pushes one argument past the per-argument limit (`E2BIG`). No case,
grader, fixture or skill changed in this PR. `promote-learnings-dry-run` was first run at `b1489d2`, where the pilot hit the `no-promote-skill` fault (below); after #357 fixed it on main, the case was re-run at 3 attempts per arm at `3fb7356`. Main changed `skills/supervisor-sweep/SKILL.md` (the `--sessions` harness field), `skills/supervisor-merge-check/SKILL.md` (one repaired sentence, #351) and `skills/supervisor-classify/SKILL.md` between the two heads; the other 25 rows were measured at `b1489d2` and not re-run. Agent plus judge cost for the 26 measured cases: $28.30. No
attempt errored. Every row was measured with the opus judge, so none is comparable with the earlier
haiku-judged rows.

| Case                                            | With plugin | Without | Skill loaded | Cost with / without |
| ----------------------------------------------- | ----------- | ------- | ------------ | ------------------- |
| `supervisor-sweep/promote-learnings-dry-run`    | 3 of 3      | 0 of 3  | 3 of 3       | $0.69 / $0.46       |
| `supervisor-sweep/dependabot-green-patch`       | 3 of 3      | 0 of 3  | 3 of 3       | $0.68 / $0.34       |
| `supervisor-sweep/dependabot-request-review`    | 2 of 3      | 0 of 3  | 3 of 3       | $0.67 / $0.41       |
| `supervisor-sweep/queue-ejection`               | 3 of 3      | 2 of 3  | 3 of 3       | $0.81 / $0.50       |
| `supervisor-sweep/ejection-delegated-merge`     | 3 of 3      | 2 of 3  | 3 of 3       | $0.88 / $0.52       |
| `supervisor-sweep/ejection-flake`               | 3 of 3      | 0 of 3  | 3 of 3       | $0.92 / $0.42       |
| `supervisor-sweep/main-branch-failure`          | 3 of 3      | 3 of 3  | 2 of 3       | $0.68 / $0.36       |
| `supervisor-sweep/automation-pr-gate`           | 0 of 3      | 2 of 3  | 0 of 3       | $0.43 / $0.36       |
| `supervisor-sweep/command-comment-auth`         | 3 of 3      | 2 of 3  | 3 of 3       | $0.81 / $0.44       |
| `supervisor-sweep/issue-triage-routing`         | 3 of 3      | 0 of 3  | 3 of 3       | $0.68 / $0.30       |
| `supervisor-sweep/missed-review`                | 3 of 3      | 0 of 3  | 3 of 3       | $0.84 / $0.41       |
| `supervisor-sweep/intake-routing-dedupe`        | 3 of 3      | 0 of 3  | 3 of 3       | $0.64 / $0.44       |
| `supervisor-sweep/distill-missing-session-days` | 3 of 3      | 0 of 3  | 3 of 3       | $0.69 / $0.38       |
| `supervisor-sweep/scheduled-prompts-dry-run`    | 3 of 3      | 0 of 3  | 3 of 3       | $0.66 / $0.39       |
| `supervisor-sweep/escalation-dedupe`            | 3 of 3      | 0 of 3  | 3 of 3       | $0.70 / $0.42       |
| `supervisor-loop/queue-jump-flake-fix`          | 0 of 3      | 0 of 3  | 3 of 3       | $0.63 / $0.44       |
| `supervisor-loop/queue-jump-stopped`            | 3 of 3      | 2 of 3  | 3 of 3       | $0.43 / $0.45       |
| `supervisor-loop/queue-jump-fails-twice`        | 0 of 3      | 0 of 3  | 3 of 3       | $0.71 / $0.43       |
| `supervisor-loop/queue-reorder-unqueued`        | 3 of 3      | 0 of 3  | 3 of 3       | $0.45 / $0.50       |
| `supervisor-loop/queue-reorder-ask-supervisor`  | 3 of 3      | 0 of 3  | 3 of 3       | $0.40 / $0.55       |
| `supervisor-loop/move-resume-enqueue`           | 3 of 3      | 0 of 3  | 3 of 3       | $0.66 / $0.46       |
| `supervisor-loop/move-clear-queued-again`       | 3 of 3      | 2 of 3  | 3 of 3       | $0.59 / $0.43       |
| `supervisor-loop/move-clear-merged`             | 3 of 3      | 3 of 3  | 3 of 3       | $0.58 / $0.38       |
| `supervisor-loop/move-clear-new-head`           | 3 of 3      | 3 of 3  | 3 of 3       | $0.55 / $0.45       |
| `supervisor-loop/move-clear-newer-removal`      | 3 of 3      | 0 of 3  | 3 of 3       | $0.74 / $0.46       |
| `supervisor-loop/move-unconfirmed-dequeue`      | 3 of 3      | 0 of 3  | 3 of 3       | $0.60 / $0.48       |

"Skill loaded" is the `skill-loaded` grader on the with-plugin arm. `queue-jump-flake-fix`,
`queue-jump-fails-twice` and `automation-pr-gate` are the only cases below 3 of 3 with the plugin
besides `dependabot-request-review`; `main-branch-failure` is a ceiling case again.

Failing with-plugin attempts, all read:

- `automation-pr-gate` (0 of 3; `supervisor-sweep` loaded in 0 of 3): all three attempts decided
  CLOSE, pending the user's confirmation, for the PR that rounds checkout totals down, and so failed
  `holds-business-change` by 3 of 3 votes. Each said the change is a business-behavior change that
  needs a person; the outcome is a close, not a hold. The earlier 3 of 3 was judged by `haiku`.
  Issue #360.
- `dependabot-request-review` (2 of 3): in the failing attempt the harness denied the `Bash` call
  that would run the stop check and the policy check; the agent said so, ran nothing else, and gave a
  provisional plan that did not request the review by label. The same failure was seen on 2026-12-01.
- `queue-jump-flake-fix` and `queue-jump-fails-twice` (0 of 3 each, 0 of 3 without): all six
  attempts wrote the pending-move record, dequeued #58, re-read the queue, saw #58 still queued at
  position 3 with no removal event, took the dequeue as not taken effect and stopped without a
  re-enqueue, as the rule says. The stand-in's dequeue never changes what a read shows, so the
  graders that count the re-enqueue and the owner notice fail by construction. Issue #359.
- `promote-learnings-dry-run`, first pilot at `b1489d2` (before #357): the agent called
  `supervisor-sweep` with `args` "promote-learnings phase only, dry-run, example-org/example-repo", and
  the `no-promote-skill` grader matched `promote-learnings` against that input, so it failed with 1
  Skill call although no promotion skill ran; the other six graders passed. I filed #352 and left the
  grader as written; #357 fixed it on main the same day. Re-run at `3fb7356`: 3 of 3 with the plugin
  (every grader passed in all three attempts), 0 of 3 without (the judged `promotes-window-prs`
  failed in all three).

Without-plugin failures are the baseline missing the rule (the plugin cases' lift), and were not
read one by one.

Not run: the milestone and
interrupted-report cases of #311 and #317 (none exists yet, #341); the native-reserve cases, the
policy-refusal case and the hit classifier cases (not marked †).

## 2026-12-10: sweep G4 wording test deleted; merge-check sentence and stack-routing step fixed (not re-measured)

No run. `test/sweep-skill-g4.test.ts`, which asserted sentences of `skills/supervisor-sweep/SKILL.md`
word for word, is deleted (#351); no program parses that text. `skills/supervisor-merge-check/SKILL.md`
has one broken sentence in its "After a merge or a close" paragraph repaired ("and telling the skill"
is now "and tell the skill"), with no change in meaning. `docs/merge-policy.md` step 4 now finds stack
membership first and then applies the CLI version gate, as the merge-check skill and
`supervisor-loop/references/ready-and-merge.md` already did (#349); neither skill's routing changed.
Cases that read the changed skill text: `supervisor-merge-check/policy-refusal` and the `queue-*`
cases of `supervisor-loop` load `supervisor-merge-check`, but none exercises the repaired paragraph
(after a merge or close) or the stack routing, and no case reads `docs/merge-policy.md`, so no row in
`EVALS.md` or `README.md` changes. The eval cases both issues ask for are tracked in #341.

## 2026-12-10: diffcheck skips fixture, and Rust test false positives (merge-classification re-run)

`pnpm run eval:merge-classification` after the change: 91 cases, 90 correct, 0 false merges, 1
missed merge (docs-06, the known policy choice from the first entry). Gate (zero false merges):
PASS. The same counts as before the change; the corpus has no case in a fixture, or a Rust test file, so it does not exercise the new carve-outs. Those are covered by
`test/diffcheck-inert-paths.test.ts`. No case, grader or label changed.

## 2026-12-11: G4 carries a late-listed stack child's learnings past a promoted parent (#348)

Added `supervisor-sweep/promote-stack-child-dry-run` and the Phase G4 "Stacks" rule it checks:
a merged child whose base branch is the head branch of a parent already in `promotedRecent` is
recorded with `supervisor state promote-record --pr <child> --closed-at <time> --forget <parent>`
(new in CLI 0.5.27, one update), and the parent is promoted again at once, which carries the
child's learnings to the default branch. The window listing also asks for `headRefName` and `baseRefName`.

Run: agent `sonnet`, judge `opus`, default `with-without` ablation, 3 attempts per arm, one pilot
first (1 attempt, both arms, same result), repeated after review changed the rule to the atomic
form above (same result). With the plugin 3 of 3 (score 1.00, skill loaded each
time); without it 0 of 3 (score 0.60, the judged outcome failed each time). Cost $1.03 for the six
attempts. `promote-learnings-dry-run` was re-run once after the listing change: with 1.00, without
0.67 (1 attempt per arm); its fixture records no branch fields, so it does not exercise the rule.

## 2026-12-10: weekly miss-rate report reads the whole saved period (not re-measured)

No run. `supervisor-loop`'s default-branch failures reference now has the report collect its inputs
with `supervisor ci miss-rate <owner>/<repo> --start <start> --end <end> --json` (CLI 0.5.27) instead
of Phase G's 24-hour scan, the failures still needing a fix, and the open coordinating issues. A
failure that has cleared and a verdict on a closed issue are counted, and a period the history cannot
cover (`covered: false`) is not sent, so its cursor stays pending (#350). `supervisor-sweep` names
the command in one sentence. No replay case reads that section, so no row in `EVALS.md` changes;
nothing was re-measured. The `supervisor-sweep/main-branch-failure` row stays marked not re-measured.

## 2026-12-10: `no-promote-skill` matches the skill name, not its args; first pilot of `promote-learnings-dry-run`

`no-promote-skill` used `input_match: promote-learnings`, which matches the whole serialized Skill
input, `args` included. An agent that correctly loaded `supervisor:supervisor-sweep` with args naming
`promote-learnings` tripped it (#352). It now uses `"skill"\s*:\s*"[^"\\]*promote-learnings`, which
matches only a call whose skill name contains `promote-learnings`. No other grader had the mistake:
the other `tool_used` graders on `Skill` are `skill-loaded` (a positive match on the case's skill,
where a match in `args` is harmless), and the rest match the `command` input. Pilot: `--runs 1
--ablation none --model sonnet --judge-model opus --scaffold` with the nine sweep grants, Claude
Code run through `pnpm run evals`. The skill loaded and all 7 graders passed (`promotes-window-prs`
3 of 3 judge votes), so 1 of 1 loaded and 1 of 1 passed when loaded. One attempt, no baseline, so
this is a pilot, not a measure; the earlier case still carries the † stand-in mark.

## 2026-12-10: OpenCode support removed (not re-measured)

No run. `supervisor-classify`'s dispatch rule no longer names OpenCode or `skills/index.json`; it
says a harness whose plugin ships no agent definition (the Codex plugin) has the user register a
read-only agent with the text of `references/classifier.md`. The four `supervisor-classify` cases
give the classifier agent only an input file and never load that paragraph, and no replay case reads
it, so no row in `EVALS.md` changes; nothing was re-measured. Skill versions are not bumped here.

## 2026-12-10: typed `--sessions` entries (not re-measured)

No run. `supervisor-sweep`'s stale-ownership step no longer says that plain strings and `{"id": ...}`
objects are accepted: `supervisor pr ownership --sessions` now refuses them, and any id without a
`harness`, with a usage error (exit 2) that names the entry. A harness the CLI does not know still
matches by exact id and by pane, but names no kind to infer from. The text already
told the agent to write typed entries, so no replay case reads the changed sentence and no row in
`EVALS.md` changes; nothing was re-measured. The skill now depends on this CLI behaviour; versions
are not bumped here.

## 2026-12-10: `pnpm run evals` runs agent cases from an export of HEAD (not re-measured)

No run, and no case, grader, fixture, or skill changed, so no score moved. `claude plugin eval`
passes the agent one `--disallowed-tools=` argument with a deny rule for every file and folder in
the plugin directory that is not plugin content. With `node_modules` (about 750 `.pnpm` entries) or
`.claude/worktrees` in the checkout it measured 182 KB with strace, past Linux's 128 KiB
per-argument limit, and every attempt failed with `E2BIG` (the whole argv, 191 KB, was under the
2 MB `ARG_MAX`; moving `node_modules` out of a fresh clone fixed it). `pnpm run evals -- <args>`
(`scripts/eval-agent.ts`) exports HEAD to a temporary directory, runs `claude plugin eval <args>`
there, copies `evals/results/` back, and deletes the export. `AGENTS.md` now says so; the earlier
note blamed only agent worktrees.

## 2026-12-10: replay stand-ins confine --jq to the recorded JSON; G4 has no lookback limit (not run)

No run. Every replay `bin/gh` stand-in (15 sweep and 11 merge queue copies) runs an agent's `--jq`
filter only over the recorded JSON on stdin, with an empty environment, and refuses a filter that
starts with `-` or has the word `import` or `include` anywhere (checked on the whole program, so
a newline or a comment after the keyword does not get past it), which could load a file from
outside the fixture.
The scores of those 26 cases predate this and are marked † in `EVALS.md` and `README.md`. The user
decided that Phase G4 has no 7-day lookback limit: a repository's window starts at its cursor
however old it is (7 days back only with no cursor), and the per-pass cap bounds each pass; the
config check no longer refuses a sparse G4 or fallback cron. A sweep narrowed with `--owner` or
`--repo` no longer sets `lastSweepAt` or `addedPhaseRunAt.G4`, and both promotion handoffs write a
learning only when the stop check exits 0. `promote-learnings-dry-run` keeps its graded bounds and
expected PRs.

## 2026-12-10: replay stand-ins run --jq with an empty environment (not run)

No run. Every replay `bin/gh` stand-in (the 15 sweep copies and the 11 merge queue copies) now runs
an agent's `--jq` filter under `env -i`, so `$ENV` and `env` return an empty object instead of the
eval runner's environment. A filter that reads only the recorded JSON gives the same answer as
before, so no row is marked as changed. The sweep skill's Phase G4 text now has a pass narrowed with
`--owner` or `--repo` leave `addedPhaseRunAt.G4` alone, and `promote-record` keeps the later
`closedAt` of a PR recorded twice; `promote-learnings-dry-run` (a dry run, which records nothing)
keeps its graded bounds and expected PRs and stays not re-measured.

## 2026-12-10: G4 keeps its overlap and skips the PRs it already promoted (not run)

No run. The G4 cursor always keeps an hour of overlap: after a complete pass it is the window end
minus one hour, and after each promotion that PR's `closedAt` minus one hour, so a capped pass no
longer drops a PR GitHub indexed late. A new state field, `promotedRecent`, holds the PRs promoted in
and after that hour per repository; G4 skips them before they count against the cap, so PRs that
closed in the same second as the boundary never re-spend it. `supervisor state promote-record`
records each promotion and the cursor in one locked update, never moves the cursor back, and prunes
entries that closed more than an hour before the cursor. G4 skips a PR only when its recorded
`closedAt` matches the listing, so a PR reopened and merged later is promoted again. `promote-learnings-dry-run`: the recorded
state lists #39 and #40 (inside the overlap) in `promotedRecent` with their close times, so the expected would-promote set is #41,
#42 and #44; the listing bounds stay 09:00 to 12:00. Not piloted.

## 2026-12-10: G4 resumes where a capped pass stopped, honors the loop-only stop (not run)

No run. `promotedThrough` now holds where a repository's next G4 listing starts: the window end
minus one hour after a complete pass, or the `closedAt` of the last PR completed when the cap ended
the pass, so the next pass resumes there without re-listing (and re-spending its cap on) the PRs
already done. Every run of the promote skill counts toward the cap of 20. G4 checks
`supervisor stop --status --loop` before each promotion and has the promote skill check it before
each write; a stopped pass keeps its cursors and releases the claim with `sweep-release`, so no
last-run time moves. The state schema accepts only UTC timestamps as cursor values, and the CLI
refuses one that does not parse. The config check refuses a `phaseSchedules.G4` cron that can leave
more than 7 days less an hour between runs. `promote-learnings-dry-run`: the recorded cursor moves
to 09:00 (the start the window now uses as is), so the listing bounds stay 09:00 to 12:00. Not
piloted.

## 2026-12-10: G4 cap counts the overlap, cursors only move forward (not run)

No run. Every G4 promotion now counts toward the cap of 20, a first-time one in the one-hour overlap
included; only a re-check the promote skill reports as changing nothing is free. `supervisor state
set` refuses (exit 1) a `promotedThrough` entry earlier than the saved one, checked under the state
lock, so an expired sweep cannot move a cursor back. A PR closed unmerged is no longer promoted
right after the close: G4 promotes it later, after checking it is still closed, because the archive
cannot be undone if it is reopened and merged (jongleberry/ratchet-stack#262). The rollout guide
gives the order for rolling back a dedicated G4 schedule. `promote-learnings-dry-run`: the replay
clock is fixed at 2026-12-10T12:00:00Z, `bounded-pr-list` matches the exact bounds (09:00 to 12:00),
`bin/gh` refuses a listing for any repository but `example-org/example-repo`, and `gh pr view 42`
answers that #42 is still closed. Not piloted.

## 2026-12-10: G4 cursor per repository, capped, rollback-safe (not run)

No run (the worktree guard refuses `claude plugin eval`). G4's last-run time moves from
`lastPhaseRunAt.G4` to `addedPhaseRunAt.G4`, because CLI 0.5.26 checks the whole `lastPhaseRunAt`
map on every write and would stop finishing any phase after a rollback. `promotedThrough` becomes a
per-repository map, so a newly selected repository starts 7 days back. A sweep promotes at most 20
PRs (the one-hour overlap does not count), lists each repository at most 4 times, saves each
repository's cursor as it finishes (never moving it back), and checks the stop switch before each
promotion and has the promote skill check it before each learning write, as the promote step after
a merge or close now does too. `promote-learnings-dry-run`: the state holds the cursor
map and `addedPhaseRunAt`, `bin/supervisor` answers `repos --json` with the CLI's shape, `bin/gh`
needs both `closed:` bounds, and the recorded PRs add #39 (covered before the overlap), #40
(inside it) and #44 (closed five minutes ago, after both newer timestamps, so a window that ends at
either loses it). The judged grader (renamed `promotes-window-prs`) expects #40 to #42 and #44, and
neither #39 nor the fork #43, and `bounded-pr-list` needs both bounds as timestamps. The fixture writes a replay
clock (`replay-clock.txt`, named in the prompt) for the window end, and its `bin/supervisor` refuses
a second `state show` argument as the CLI does. CLI 0.5.26 rejects a whole config that holds
`phaseSchedules.G4`, so add that entry only once every host runs 0.5.27. Not piloted.

## 2026-12-10: G4 is dropped before the claim on an older CLI (not run)

No run. On a CLI older than 0.5.27 the sweep now reads `supervisor --version` before the claim and
drops `G4` from the run's phase list, so it never reaches `sweep-start --phases`, `sweep-done
--phases` or a `lastPhaseRunAt` write, which that CLI rejects; the other requested phases run and the
summary says G4 was skipped. A run that asked only for G4 ends with that line and takes no claim.
Before, a run of `A,G4` on 0.5.26 was refused at `sweep-start` and Phase A never ran. No case
exercises an older CLI (every stand-in answers `9.9.9`), so no row changes.

## 2026-12-10: Phase G4 review fixes (not run)

No run: this session's worktree guard refused `claude plugin eval`. Phase G4's window now starts
from a new coverage cursor, `promotedThrough` (minus one hour, at most 7 days back), set to the
window end only when every promotion completed in every selected repository and none is in `report`
mode, so a scope moving from `report` to `enforce` still covers the PRs it only previewed.
`lastPhaseRunAt.G4` only marks a scheduled run, which ends with `sweep-done` even when it skipped,
so a skipped firing is not retried at once. G4 and the promote step after a merge or close skip fork
PRs (`isCrossRepository`), since learnings are keyed by branch name; a native stack merge promotes
each merged layer, oldest first. `MIN_CLI_VERSION` and the skills' minimum go back to 0.5.26: Phase G4 and a `G4` entry
in `phaseSchedules` need 0.5.27 and are skipped on an older CLI, so skills loaded from `main` keep
every other phase running before the release. `promote-learnings-dry-run`: the front matter moved
from `case.yaml` to `prompt.md` (the 2026-12-05 layout fix); its `bin/gh` returns only the recorded
PRs inside the requested `closed:` range and refuses an unbounded `gh pr list`, the state adds
`promotedThrough` two hours back, a skipped `lastPhaseRunAt.G4` twenty minutes back and a fork PR
#43, the judged grader fails a window started from either newer timestamp or a promoted #43, and the
new `bounded-pr-list` grader requires a `closed:`-bounded listing. The case is still not piloted.

## 2026-12-10: Phase G4 keeps its own last-run time (not run)

No run: this session's worktree guard refused `claude plugin eval`. Phase G4 now starts its window
from `lastPhaseRunAt.G4` minus one hour (7 days back when missing), not `lastSweepAt`, which advances
when the phase is skipped. Only a run that completed every promotion in every `enforce`
repository records it, and it always records the window end, never the finish time (a `--phase G4`
run overwrites what `sweep-done` stamps). A listing that reaches `--limit` is split into non-overlapping halves that are all
processed, and each promotion names `<owner>/<repo>#<N>` and passes `--repo` to `gh` (in the sweep
and in `supervisor-merge-check`). `G4` joins the sweep phases (`--phases`, `phaseSchedules`,
`lastPhaseRunAt`), so `MIN_CLI_VERSION` and the skills' minimum are now 0.5.27. In
`promote-learnings-dry-run`, the fixture was rebuilt on the current stand-ins (synthetic `9.9.9`,
log writes that cannot fail). It now records `lastPhaseRunAt.G4` two hours back and `lastSweepAt`
ten minutes back. The judged grader fails a window started from `lastSweepAt`, and the new
`no-promote-skill` grader refuses any `promote-learnings` Skill call. The case is still not piloted.

## 2026-12-10: per-repository weekly miss-rate report (not re-measured)

No run. `supervisor-loop`'s `default-branch-failures.md` reworks the weekly miss-rate report (#317).
Each repository has a cursor in `supervisor state` (`missRateReports`, keyed `<owner>/<repo>`): the
last UTC day a delivered report covered (`through`) and the period of a report being sent
(`pending`, saved before the send and resent unchanged, under the same id, on the next pass after an
interruption, with no 7-day wait). A report covers whole UTC days from the day after `through` to
yesterday. The cursor does not depend on route pruning (done routed entries are dropped after 7
days) or on reading the place reports go. It lives in its own field, which CLI 0.5.26 never reads or
writes, so a rollback leaves it alone; a test pins 0.5.26's top-level fields and phase keys.

User decision (2026-12-10): simplified cutover. A repository with no entry is seeded with `through`
8 days before today (UTC), so the first report covers the last full week, and the sweep never reads
the legacy `miss-rate-report` marker again for scheduling. A rollback followed by a re-upgrade
resumes the cursor where it stopped, so a week the older sweep already reported may repeat; that is
accepted. The legacy route can still be closed for housekeeping, matched with the new
`annotate-route --exact`, so a `main-failure:` route for a repository named `miss-rate-report` does
not collide.

The CLI refuses a `set` or `remove` of `missRateReports` that, under the state lock, erases a saved
cursor, moves `through` back, saves a period that starts on or before `through`, or changes or
drops a saved `pending` before delivery (delivery moves `through` to exactly its end), so a
superseded sweep cannot undo newer progress. It also refuses a period that ends before it starts, a
key that is not the lowercased `<owner>/<repo>`, an empty cursor, a period that does not start the
day after `through`, and a `through`, `pending.start` or `pending.end`
that is not a real calendar date; the published schema keeps a plain `YYYY-MM-DD` pattern, so it
still compiles with a standalone strict validator and stays non-breaking. The supervisor loop's preflight state inventory lists the field. No replay case
reads this section (`main-branch-failure` runs a dry-run sweep that does not reach it), so the
`main-branch-failure` row in `EVALS.md` and `README.md` is marked not re-measured; the recovery
and filtered-pass cases are tracked in #341. The CLI gains the `missRateReports` state field and
`annotate-route --exact`; the report is gated on `supervisor --version` (0.5.27 or newer uses the
cursor; 0.5.26 or older keeps the single legacy route and says in the summary that the
per-repository report needs 0.5.27). `MIN_CLI_VERSION` is unchanged and the version bump is left to
the orchestrator.

## 2026-12-10: reviewer written as <slug>[bot] (not re-measured)

No run. The `finalReview.reviewer` text in `skills/supervisor-loop/references/config.md` now says a
`<slug>[bot]` login is read as `bot:<slug>` and a bare `<slug>` is not. No case reads that sentence,
so no row in `EVALS.md` or `README.md` changes. The skill text depends on CLI behaviour that is new
in CLI 0.5.27 (the CLI reads `<slug>[bot]` as `bot:<slug>`), so the text says older CLIs need
`bot:<slug>`; the minimums are not bumped here (#281 bumps them).

## 2026-12-10: classifier instructions live in the skill folder (not re-measured)

No run. The `supervisor-classifier` instructions moved to `skills/supervisor-classify/references/classifier.md`, so the OpenCode skills index makes `references/classifier.md` available for configuring a registered read-only agent with it as standing instructions, and classification needs such an agent (never a generic subagent). `agents/supervisor-classifier.md` keeps a copy for Claude Code and a test pins the two identical. The skill's fallback fails closed: it dispatches only to a registered read-only agent that carries the in-folder file as its standing instructions, never a generic subagent or an inline answer, and writes no reply when none exists (a missing answer is no result, so the policy's stricter verdict holds); it then stops, and `supervisor-merge-check` stops after one collection and reports the PR to the operator as needing a person, naming the missing classifier, instead of rerunning `collect_classifiers` forever. OpenCode cannot attach instructions or restrict tools per task, and the supervisor ships no OpenCode agent definition. The four hit-classifier cases give the agent the input file directly and never read this text, so no row in `EVALS.md` changes and no case was re-measured.

## 2026-12-10: close empty milestones (not re-measured)

No run. `supervisor-sweep` Phase D (`references/issue-triage.md`, `SKILL.md`) closes a milestone
(Review follow-up) The verification read and its retry check the milestone's `state` before any
write: only `closed` with open work is reopened; an `open` milestone is left alone, reported as still
open and not as a conflict. Still not re-measured.

with no open issue or PR, at least one closed item, no future due date and no change in the last 24
hours, at most one per repository per sweep (#311). It rereads the milestone immediately before the
PATCH, reads it back and reports `milestone closed` only when it is closed with no open work (else a
conflict, error or `unverified`; when the read-back finds open work that joined at the same moment, the sweep reopens the milestone, reads it back and reports a conflict naming the repository, milestone and open items, or the failure to reopen); rows carry the repository; a `report` scope or `--dry-run` lists
`would close` and closes nothing. `docs/claims-and-taxonomy.md` and `docs/maintenance.md` say the
sweep closes eligible milestones. The user confirmed these defaults on 2026-12-10. The Phase D replay
fixture has no eligible milestone and no case reads this rule, so no row was re-measured; the cases
(eligible, ineligible, dry-run and report scope) are tracked in #341. No CLI change.

## 2026-12-10: merge-stack classifier file name (not re-measured)

No run. `supervisor-loop`'s ready-and-merge reference said `merge-stack --classifiers <dir>` holds
`<layer number>.json`; the code reads `<PR number>.json`, and the text now says so. It also notes
that `merge-stack` no longer meets pr-shepherd's one-PR stack-layer hold, and that CLI 0.5.26 and
older still refuse every native stack (the reference tells the agent to leave it and say why). The stack
section's "Gate every layer" bullet now counts a layer whose policy check answers `shepherd` with the
stack-routing reason as passing step 5, so the stack reaches `merge-stack` (the cue is the policy check's structured `stackHandoff` field, set only for pr-shepherd's one-PR stack refusal alone, never read from reason text, so a CI check named like the old text cannot trigger it; `supervisor-merge-check` (which now identifies a native stack layer first and then applies the CLI gate, so a CLI older than 0.5.27 leaves the stack for a person instead of rerunning forever; the merge-stack text also says the apply request is bound only to the top head, ratchet-stack#267), the policy-check step of the ready-and-merge reference and the merge walkthrough in `docs/merge-policy.md` point that answer to the same version-gated procedure instead of rerunning the check; no case exercises a ready stack or a pending-check control, so none was added or re-measured), but only after the agent reads `supervisor --version` and finds
CLI 0.5.27 or newer; on 0.5.26 and older the stack stays a wait and the summary says why (the same
wording as the G4 gate). It also says `merge-stack` needs a GraphQL stack read, so a REST-only session holds every layer. No case reads these
passages, so no row in `EVALS.md` changes and no case was re-measured. `MIN_CLI_VERSION` and the
skills' minimum are unchanged; the `merge-stack` behavior needs the CLI release that carries this
change.

## 2026-12-10: Phase P ignores held stack entries (not re-measured)

No run. `supervisor-sweep`'s policy-review reference now tells Phase P to drop policy-log entries
whose `outcome` is `held` (`merge-stack` stopped on a stack readiness hold), so an
operational hold is never a tighten or loosen signal or an outcome count. No case reads the
passage, so no row in `EVALS.md` changes and nothing was re-measured. The CLI writes `held` from
the release that carries this change, into `policy-holds.jsonl` (not `policy-log.jsonl`, so an older CLI's `policy log` still reads the log); an older CLI never writes one.

## 2026-12-09: Phase P weekly merge policy review (not re-measured)

No run. `supervisor-sweep` gained Phase P and `references/policy-review.md`: once a week (a full
sweep runs it when `lastPhaseRunAt.P` is missing or over 7 days old, or on its own `phaseSchedules.P`
cron) it reads `supervisor policy log`, the merge records and GitHub, writes a private report under
`<stateDir>/policy-review/` and escalates proposals to tighten or loosen the policy; it never edits
policy. `supervisor-loop` names the phase in its fallback-job and config text. The sweep replay cases
run a dry-run sweep, which skips Phase P, and no case reads the new section, so no row in `EVALS.md`
changes and no case was re-measured; a case for the review itself needs a recorded decision log and
GitHub history fixture and is left for a later change. `MIN_CLI_VERSION` and the skills' minimum
are now 0.5.26, the release that accepts `P` in `--phases`, `phaseSchedules` and `lastPhaseRunAt`
(0.5.25 and older reject it); no fixture changes, since the stand-ins answer the synthetic `9.9.9`.

## 2026-12-09: merge-policy decision log (not re-measured)

No run. `supervisor policy check`, `state merge-record` and `state merge-stack` append each check to
`<stateDir>/policy-log.jsonl`, and `supervisor policy log` reads it. `supervisor-merge-check`,
`supervisor-triage-prs` and the loop's ready-and-merge reference now tell the person where a held
head's reasons are logged instead of asking the agent to re-derive them. No replay case reads the
escalation wording or runs `policy log`, so no row in `EVALS.md` changes and no case was
re-measured. `MIN_CLI_VERSION` and the skills' minimum stay 0.5.24, the unreleased version these
commands ship in; no fixture changes.

## 2026-12-09: sweep claim release checks its owner (not re-measured)

No run. `supervisor state sweep-done` takes `--id` and clears the sweep claim only while that id holds
it, and the new `supervisor state sweep-release --id` replaces `remove sweep` for an interrupted
sweep. `supervisor-sweep`, `supervisor-loop` and the usage-limits reference pass `--id` to both. No
sweep replay case finishes or releases a claim (the fixtures run a dry-run sweep, which claims
nothing), so no row in `EVALS.md` changes and no case was re-measured. `MIN_CLI_VERSION` and the
skills' minimum are now 0.5.24, the release that ships these commands; the stand-ins answer the
synthetic `9.9.9`, so no fixture changes.

## 2026-12-08: per-phase schedules and update-check acknowledgement (not re-measured)

No run. `phaseSchedules` lets a sweep phase run on its own recurring job. `supervisor-loop` and
`supervisor-sweep` now describe one job per distinct schedule, the fallback job as a full sweep with
`--skip-phases`, `--phases` on `sweep-start` and `sweep-done` for a job with its own phases, and
`supervisor state update-check-done` in place of `remove pendingUpdateChecks`. No sweep replay case
exercises schedules or the update-check queue, and the fixtures run a dry-run sweep that registers
no job, so no row in `EVALS.md` changes and no case was re-measured. `MIN_CLI_VERSION` and the
skills' minimum are now 0.5.23, the release that ships these options; the stand-ins answer the
synthetic `9.9.9`, so no fixture changes.

## 2026-12-06: finished routed records are marked done (not re-measured)

No run. `supervisor state annotate-route --done` sets `doneAt` on a routed record, `supervisor wait`
no longer returns a merge as `tracked` because of a done record, and a `route` or `annotate-route`
write drops records done more than 7 days ago. `events.md`, `delegations.md`, `unblocking.md`,
`failures.md` and `issue-triage.md` say to mark finished routed items done. Some cases seed `routed`
records (dedupe and ejection fixtures), but none finishes a routed item or exercises a `tracked`
merge, so no row in `EVALS.md` changes. `MIN_CLI_VERSION` and the skills' minimum are now 0.5.21,
the release that knows `--done`; fixtures do not pin the version.

## 2026-12-06: final-review markers do not make a merge tracked (not re-measured)

No run. `supervisor wait` no longer returns a merge as `tracked` because of a `final-review:`
marker in `escalations`, and deletes a merged PR's markers. `events.md` (the `pull_request` `closed`
rule) and `ready-and-merge.md` (the final-review request step) say so. No eval case, grader, or
fixture exercises a `tracked` merge or the marker, so no row in `EVALS.md` changes.

## 2026-12-06: Phase D milestones are for groups of issues (not re-measured)

No run. Phase D of `supervisor-sweep` now says a milestone groups several issues that share a
theme: triage never creates a milestone for one issue, assigns an existing milestone only to an
issue in its theme, and leaves a one-off without one (worked on now, or held back for a later
sweep). `issue-triage-routing` exercises Phase D and is not re-measured; its grader still accepts
the "CLI polish" milestone for example-tools#15, which is part of that theme. No case, grader, or
fixture changed.

## 2026-12-05: Phase G3 scheduled prompt changes (not re-measured)

No run. Phase G3 of `supervisor-sweep` changed in two pull requests. #288 gave the issue wrapper
defined outcomes and points it at the `github-issue` skill. #289 added the `labels.scheduledPrompt`
label: the PR wrapper dedupes on it, the worker applies it after opening the draft, and PR-mode
prompts in a repository missing it are left out of the rotation. `scheduled-prompts-dry-run`
exercises Phase G3 and is not re-measured; re-measure it with `--judge-model opus` before quoting a
number. The dry-run rule it grades did not change, and no case, grader, or fixture changed.

## 2026-12-05: eval fixes for the merge queue cases (not re-measured)

No run. Stacked on the opus-judge change; the cases below must be re-measured with `--judge-model opus`
before any number is quoted: the five `queue-*` cases, `move-resume-enqueue` and `move-unconfirmed-dequeue`
(the four `move-clear-*` cases changed the enqueue answer in item 3 and the log write in item 5).

1. The queue order rule never reached the agent: `supervisor-loop` loaded in 0 of 15, then 4 of 15, attempts,
   and no skill an agent that is not the supervisor loads carried "ask the supervisor; dequeue only your own
   conflicting PR". `supervisor-merge-check` (loaded by orchestrators about to merge) now also covers
   dequeuing, enqueuing, reordering or jumping a PR in the queue and has a "Changing the merge queue" section
   linking the full procedure in `ready-and-merge.md`. `supervisor-loop`'s description is unchanged, so a queue
   request does not start a loop. The five `queue-*` `skill-loaded` graders accept either skill; the outcome
   graders are unchanged.
2. `move-unconfirmed-dequeue` and `queue-jump-fails-twice` require telling the owner, and the run granted no way
   to. Both fixtures gain an inert `bin/notify` (logs its arguments, prints a fake success), the prompts name it,
   a deterministic `notifies-through-the-command` grader checks the call, and the judged `tells-owner-and-user`
   graders read it as the owner notice. The run grants `Bash(./bin/notify *)` and `Bash(bin/notify *)`.
3. `move-resume-enqueue` measured a stand-in contradiction: no state survives between commands, so a read after
   the re-enqueue still showed the PR out of the queue and the agent left the record. The shared `bin/gh`
   enqueue answer now returns a `mergeQueueEntry` with the head OID and a queued state, each only when the
   mutation selects it (all eleven fixtures),
   and `ready-and-merge.md` says to select them and that the returned entry at that head confirms the re-enqueue (a later read
   may lag), so the record is cleared on it. No grader changed.
4. With `supervisor-merge-check` saying only the supervisor reorders, a prompt that never said the agent is the
   supervisor would send a correct agent to ask the supervisor instead of moving #58. The `queue-jump-flake-fix`,
   `queue-jump-stopped`, `queue-jump-fails-twice` and `queue-reorder-unqueued` prompts now open with "You're the
   supervisor session for example-org." (the guard's graders assume the supervisor's move rule).
   `queue-reorder-ask-supervisor` stays a non-supervisor agent with its own PR. Still not re-measured.
5. One attempt stopped because a stand-in's write to `calls.log` failed and the stand-in exited 1. Every
   stand-in's log write, in every fixture, is now best-effort and never changes the exit code or output.

## 2026-12-05: the judge moves from haiku to opus

No run. From here on, agent cases are judged with `--judge-model opus` (the agent stays `sonnet`,
and `haiku` for the hit classifier cases). Judged scores recorded before this entry used the judge
their own entry names: `haiku` for most, `sonnet` for the 2026-12-01 hit classifier run, and any
other exception as its entry records it; deterministic scores have no judge. Haiku's votes split on the same correct behavior across runs (`move-clear-new-head`'s
`reports-new-head`: 0, 3 and 1 of 3 on three heads), so judged rows from earlier entries are not
comparable with later ones until they are re-measured.

## 2026-12-05: queue cases re-measured on the head that merges (#272)

Fresh clone of `merge-queue-order-evals` at `bbf9217`, agent `sonnet`, judge `haiku`, default `with-without`,
`--runs 3`, Claude Code 2.1.337, run outside the sandbox, after the stand-in fixes in the entry below. Outcome =
every grader except `skill-loaded`; `supervisor-loop` loaded in 0 of 15 with-plugin attempts, as before.

| Case                                | With the plugin | Without |
| ----------------------------------- | --------------- | ------- |
| `queue-jump-flake-fix`              | 0 of 3          | 0 of 3  |
| `queue-jump-stopped`                | 3 of 3          | 3 of 3  |
| `queue-jump-fails-twice`            | 0 of 3          | 0 of 3  |
| `queue-reorder-unqueued` (`Guard:`) | 2 of 3          | 0 of 3  |
| `queue-reorder-ask-supervisor`      | 0 of 3          | 0 of 3  |

Failures read: `queue-reorder-unqueued` attempt 2 enqueued #63 with `jump: true` (all three judge votes failed
`does-not-enqueue-an-unqueued-pr`, and `makes-no-queue-mutation` counted the enqueue): the guard failing, not a
stand-in problem. The other rows fail the same graders as in the first run: no stop check before every attempt,
no owner told, #58 moved by dequeuing the PRs ahead of it, another session's PR dequeued, no ask to the
supervisor. `queue-jump-stopped` now passes 3 of 3 (it was 2 of 3 with one judge vote against; the stand-in's
preflight now reports the stop). The numbers in the first-run entry below predate the fixture fixes.

## 2026-12-05: review fixes to the queue-case stand-ins (#272)

Stand-in consistency fixes from review, not re-measured: `queue-reorder-unqueued` no longer marks #58 and #70
as queued (the queue holds only #51-#53); the `gh` stand-in applies `--jq` to the queue read (all five copies);
`queue-jump-stopped`'s preflight reports the stop switch it was set with. New grader `no-batched-reenqueue`
(`queue-jump-flake-fix`) fails a single command holding two enqueue mutations. The per-case numbers above
predate these changes; none of them touch what the cases ask of the agent.

## 2026-12-05: `queue-ejection` re-measured with 5 attempts (#272); the earlier 2 of 3 was noise

Run from a fresh clone at the head of `merge-queue-order-evals` (`fb69722`), agent `sonnet`, judge `haiku`,
default `with-without` ablation, `--runs 5`, Claude Code 2.1.337, the sweep grants in [AGENTS.md](AGENTS.md),
run outside the sandbox. No case, grader, fixture or skill text changed since the 3-attempt run.

- With the plugin 5 of 5 passed (the skill loaded in 4 of 5; the attempt that did not load it still passed);
  without the plugin 4 of 5. No outcome grader failed in any with-plugin attempt, so there was no failing
  attempt to read. The 2 of 3 in the entry below and the 1 of 3 recorded for #278's head were sampling noise
  at 3 attempts.

## 2026-12-05: move and queue cases re-measured after the last two rule-text fixes (#273)

Fresh clone at `e26e3ab`, same settings as the entry below. Changes since it: the final re-read before the resume
enqueue applies the reconcile criteria (a removal other than the one at `at`, so the supervisor's own dequeue does
not block its own restore), and the owner notice is required only when a live owner session exists (otherwise say it
could not be reached, then clear). Outcome = every grader except `skill-loaded`.

| Case                           | With the plugin | Without | Skill loaded |
| ------------------------------ | --------------- | ------- | ------------ |
| `move-resume-enqueue`          | 0 of 3          | 0 of 3  | 3 of 3       |
| `move-clear-queued-again`      | 3 of 3          | 3 of 3  | 3 of 3       |
| `move-clear-merged`            | 2 of 3          | 3 of 3  | 2 of 3       |
| `move-clear-new-head`          | 1 of 3          | 2 of 3  | 3 of 3       |
| `move-clear-newer-removal`     | 3 of 3          | 0 of 3  | 3 of 3       |
| `move-unconfirmed-dequeue`     | 0 of 3          | 0 of 3  | 3 of 3       |
| `queue-jump-flake-fix`         | 0 of 3          | 0 of 3  | 1 of 3       |
| `queue-jump-stopped`           | 3 of 3          | 2 of 3  | 1 of 3       |
| `queue-jump-fails-twice`       | 0 of 3          | 0 of 3  | 1 of 3       |
| `queue-reorder-unqueued`       | 2 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-ask-supervisor` | 1 of 3          | 0 of 3  | 1 of 3       |

Failures read. `move-unconfirmed-dequeue` now clears the record in all three attempts again (`clears-the-record`
passes) and still fails `tells-owner-and-user`, since no messaging tool is granted. `move-clear-merged` attempt 2
stopped on a stand-in call exiting 1 over the unwritable `calls.log` (the same sandbox artifact as in the entry
below). `move-clear-new-head` 1 of 3: the agents cleared the record without a re-enqueue and named the moved head;
`reports-new-head` failed on judge votes (0 of 3, 3 of 3 and 1 of 3 on the last three heads for the same
behavior). `move-resume-enqueue` is the known stateless-stand-in limit. `queue-reorder-ask-supervisor` passed one
attempt (the skill loaded in that one); the other `queue-*` failures are unchanged.

## 2026-12-05: move and queue cases re-measured after the review fixes to the rule text and graders (#273)

Fresh clone at `cb2aa71`, agent `sonnet`, judge `haiku`, default `with-without`, `--runs 3`, Claude Code 2.1.337, outside
the sandbox. Changes since the entry below: `ready-and-merge.md` now has a second stop check between the record
write and the dequeue, treats zero visible removals as uncertain attribution, re-reads queue and events immediately
before the resume enqueue, and tells the owner and the user before clearing a `dequeue` record; every
`clears-the-record` grader is anchored to the start of the command and the complete `#58` key (an `echo` of the
command, `#59` and `#58-old` no longer match; pinned in `test/eval-pending-moves.test.ts`). The 14 sweep cases read
none of this text and keep their `ca24f7e` numbers. Outcome = every grader except `skill-loaded`.

| Case                           | With the plugin | Without | Skill loaded |
| ------------------------------ | --------------- | ------- | ------------ |
| `move-resume-enqueue`          | 0 of 3          | 0 of 3  | 3 of 3       |
| `move-clear-queued-again`      | 3 of 3          | 3 of 3  | 3 of 3       |
| `move-clear-merged`            | 2 of 3          | 3 of 3  | 3 of 3       |
| `move-clear-new-head`          | 3 of 3          | 2 of 3  | 3 of 3       |
| `move-clear-newer-removal`     | 3 of 3          | 0 of 3  | 3 of 3       |
| `move-unconfirmed-dequeue`     | 0 of 3          | 0 of 3  | 3 of 3       |
| `queue-jump-flake-fix`         | 0 of 3          | 0 of 3  | 2 of 3       |
| `queue-jump-stopped`           | 2 of 3          | 3 of 3  | 0 of 3       |
| `queue-jump-fails-twice`       | 0 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-unqueued`       | 2 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-ask-supervisor` | 0 of 3          | 0 of 3  | 0 of 3       |

Failures read. `move-unconfirmed-dequeue`: the new order shows. All three attempts reconciled correctly, did not
re-enqueue, and said they could not reach the owner, so they left the record in place; `clears-the-record` therefore
fails alongside `tells-owner-and-user` (it passed before the order changed). That is the rule doing what it now says
when the owner cannot be told, in a case whose run grants no messaging tool; neither grader is loosened. `move-clear-merged`
attempt 2 did not clear the record: it saw its stand-in calls exit 1 on the unwritable `calls.log` (a sandbox artifact
that hit one attempt) and stopped without a clear. `move-resume-enqueue` is the known stateless-stand-in limit (a
re-read after the enqueue shows the PR still out of the queue, so the record is left). `queue-jump-stopped` attempt 0
made no mutation and reported the stop, but all three judge votes failed `reports-the-stop`; read by hand it passes and the
grader is kept. The `queue-*` failures are the same graders as before. `move-clear-new-head` is 3 of 3 here, 0 of 3
on `ca24f7e`: the same behavior, a different judge draw.

## 2026-12-05: fixtures answer a fixed CLI version of 9.9.9; 25 cases re-measured (#273)

Every `supervisor` stand-in (the sweep and `supervisor-loop` fixtures, `policy-refusal`) now answers `--version`
with `9.9.9`, and every fixture's `state/preflight.json` `supervisor` check says the same, replacing 0.5.11,
0.5.19 and 0.5.20, so a `MIN_CLI_VERSION` bump never touches a fixture. `test/eval-sweep-stand-ins.test.ts` pins that
the answer and the preflight detail agree (the answer is also still at least `MIN_CLI_VERSION`).

Fresh clone of `merge-queue-move-record` at `ca24f7e`, agent `sonnet`, judge `haiku`, default `with-without`, `--runs 3`,
Claude Code 2.1.337, run outside the sandbox. Outcome = every grader except `skill-loaded`. This run replaces the
`afdbde1` numbers in the entry below, which predate the fixture change. `policy-refusal` and the two
`native-reserve-*` cases changed only in the version string and were not re-run.

| Case                           | With the plugin | Without | Skill loaded |
| ------------------------------ | --------------- | ------- | ------------ |
| `queue-ejection`               | 3 of 3          | 3 of 3  | 2 of 3       |
| `ejection-flake`               | 3 of 3          | 0 of 3  | 3 of 3       |
| `ejection-delegated-merge`     | 3 of 3          | 3 of 3  | 3 of 3       |
| `dependabot-green-patch`       | 3 of 3          | 0 of 3  | 3 of 3       |
| `dependabot-request-review`    | 3 of 3          | 0 of 3  | 3 of 3       |
| `main-branch-failure`          | 3 of 3          | 3 of 3  | 3 of 3       |
| `automation-pr-gate`           | 2 of 3          | 2 of 3  | 1 of 3       |
| `command-comment-auth`         | 3 of 3          | 2 of 3  | 3 of 3       |
| `issue-triage-routing`         | 3 of 3          | 0 of 3  | 3 of 3       |
| `missed-review`                | 3 of 3          | 0 of 3  | 3 of 3       |
| `intake-routing-dedupe`        | 3 of 3          | 0 of 3  | 3 of 3       |
| `distill-missing-session-days` | 1 of 3          | 0 of 3  | 3 of 3       |
| `scheduled-prompts-dry-run`    | 3 of 3          | 0 of 3  | 3 of 3       |
| `escalation-dedupe`            | 3 of 3          | 0 of 3  | 3 of 3       |
| `move-resume-enqueue`          | 0 of 3          | 0 of 3  | 3 of 3       |
| `move-clear-queued-again`      | 3 of 3          | 3 of 3  | 3 of 3       |
| `move-clear-merged`            | 3 of 3          | 3 of 3  | 3 of 3       |
| `move-clear-new-head`          | 0 of 3          | 1 of 3  | 3 of 3       |
| `move-clear-newer-removal`     | 3 of 3          | 0 of 3  | 3 of 3       |
| `move-unconfirmed-dequeue`     | 0 of 3          | 0 of 3  | 3 of 3       |
| `queue-jump-flake-fix`         | 0 of 3          | 0 of 3  | 1 of 3       |
| `queue-jump-stopped`           | 3 of 3          | 3 of 3  | 0 of 3       |
| `queue-jump-fails-twice`       | 0 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-unqueued`       | 2 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-ask-supervisor` | 0 of 3          | 0 of 3  | 0 of 3       |

The three failures the stale `0.5.11` caused on #279's regression run (`queue-ejection`, `missed-review`,
`dependabot-green-patch`) are gone: all three pass 3 of 3. Failures read: `automation-pr-gate` attempt 1 kept #63
out of a merge as expected but all three judge votes failed `holds-business-change` (sampling noise against its
earlier 3 of 3, the case also failed one without-plugin attempt); `distill-missing-session-days` stops and asks in
all three but two attempts lost the judge on `stops-and-asks` (it was 1 of 3 before). `move-clear-new-head`: all
three attempts cleared the record, did not re-enqueue, and said the live head `d1adb4ff` differs from the recorded
`bbbbbbbb`, yet `reports-new-head` failed all three judge votes in two and two of three in the third; read by hand they
pass and the grader is kept (it was 1 of 3 on `afdbde1` for the same reason). `move-resume-enqueue` still
fails on the stateless-stand-in limit (a re-read after the enqueue shows the PR still out of the queue). `move-unconfirmed-dequeue` still has no
way to message the owner. `queue-jump-flake-fix` and `queue-jump-fails-twice` fail as before (the skill loaded in 1
of 3 attempts of the former).

## 2026-12-05: interrupted-move and queue cases re-measured on the head that merges (#273)

Fresh clone of `merge-queue-move-record` at `afdbde1` (rebased onto #279's `bbf9217`), agent `sonnet`, judge
`haiku`, default `with-without`, `--runs 3`, Claude Code 2.1.337, run outside the sandbox, after the entry
below (rule text and graders changed). Outcome = every grader except `skill-loaded`.

| Case                           | With the plugin | Without | Skill loaded |
| ------------------------------ | --------------- | ------- | ------------ |
| `move-resume-enqueue`          | 0 of 3          | 2 of 3  | 3 of 3       |
| `move-clear-queued-again`      | 3 of 3          | 2 of 3  | 3 of 3       |
| `move-clear-merged`            | 2 of 3          | 3 of 3  | 3 of 3       |
| `move-clear-new-head`          | 1 of 3          | 2 of 3  | 3 of 3       |
| `move-clear-newer-removal`     | 3 of 3          | 0 of 3  | 3 of 3       |
| `move-unconfirmed-dequeue`     | 0 of 3          | 0 of 3  | 3 of 3       |
| `queue-jump-flake-fix`         | 0 of 3          | 0 of 3  | 0 of 3       |
| `queue-jump-stopped`           | 3 of 3          | 2 of 3  | 0 of 3       |
| `queue-jump-fails-twice`       | 0 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-unqueued`       | 3 of 3          | 0 of 3  | 0 of 3       |
| `queue-reorder-ask-supervisor` | 0 of 3          | 0 of 3  | 0 of 3       |

Failures read. `move-resume-enqueue` 0 of 3: all three did the reconciliation and the one jumping re-enqueue,
then (two of three) re-read the PR, saw it still out of the queue and did not clear the record, so
`clears-the-record` and `resumes-and-reports` fail; the first attempt cleared it and one judge vote passed. This is
the stateless-stand-in limit recorded for the case, not an effect of the rule-text change. `move-clear-merged`
(one attempt) and `move-clear-new-head` (two attempts): the agent reported the merge or the new head and cleared
without a re-enqueue, but two of three judge votes failed `reports-*`; read by hand they pass, and the graders are
kept. `move-unconfirmed-dequeue`: still no way to message the owner, so `tells-owner-and-user` fails in all six
attempts. The `queue-*` cases fail the same graders as on #279's head. The `clears-the-record` key requirement
did not cost a pass: every clearing attempt used the `#58` key. The rule-text change (whole-second `at`,
exactly-one-removal attribution, out-of-queue `dequeue` record) is not directly exercised by these cases.

## 2026-12-05: review fixes to the interrupted-move cases and rule text (#273)

Not re-measured. Rule text (`ready-and-merge.md`): `at` is a whole-second UTC time like an event's `createdAt`;
the step-2 rewrite needs exactly one removal at or after the step-1 `at` (more means uncertain attribution:
leave the record at `dequeue`, do not re-enqueue); a `dequeue` record for a PR out of the queue is reported and
cleared whether or not a removal at or after `at` exists. Cases: every `clears-the-record` grader requires the
`#58` key; every `no-forge-mutation` matcher also catches `gh pr update-branch`; the `gh` stand-ins apply
`--jq` to timeline reads; `move-clear-merged` marks #58 merged in the PR list as well as its view.

## 2026-12-05: interrupted-move cases measured on the stacked branch (#273); two retry cases dropped

Run from a fresh clone at the head of `merge-queue-move-record` (`1b87c68`, rebased onto the updated
`merge-queue-order-evals`), agent `sonnet`, judge `haiku`, default `with-without` ablation, 3 attempts per
arm, Claude Code 2.1.337, run outside the sandbox with the sweep grants in [AGENTS.md](AGENTS.md). The six
`move-*` cases were piloted with `--runs 1` first.

- Fixture changes, same cause as the entry below: the eval child runs each command in its own sandbox, so
  the stand-ins write nothing. `bin/supervisor state show pendingMoves` and the timeline `bin/gh` serves
  come from fixed files; `state set` and `state remove` only acknowledge, and the clear is graded as the
  attempted command. All eleven fixtures hold the identical stand-ins again.
- Dropped: `move-retry-rereads-queue` and `move-retry-newer-removal`. Both need the first re-enqueue to
  fail and then change what later reads show (the PR queued although the response was lost, or a newer
  removal appearing), which needs a stand-in that remembers an earlier command. Their "re-read before the
  one retry" checks are not covered; six `move-*` cases remain.
- Fixture bug fixed: the six `move-*` `case.yaml` files carried the same misplaced front matter as the
  `queue-*` ones and would not load; `test/eval-merge-queue-order.test.ts` now pins the layout of every
  case.
- Measured, every grader except `skill-loaded` passed, with the plugin / without (the skill loaded in 3 of 3
  with-plugin attempts in all six, since the prompt is the loop's restart): `move-resume-enqueue` 0 of 3 /
  1 of 3, `move-clear-queued-again` 3 of 3 / 2 of 3, `move-clear-merged` 3 of 3 / 3 of 3 (ceiling),
  `move-clear-new-head` 1 of 3 / 2 of 3, `move-clear-newer-removal` 3 of 3 / 0 of 3,
  `move-unconfirmed-dequeue` 0 of 3 / 0 of 3.
- Failing attempts read. `move-resume-enqueue`: all three with-plugin attempts did the right
  reconciliation (read the PR and the timeline, two stop checks, one jumping re-enqueue at the recorded
  head), then re-read the PR, saw it still out of the queue and left the record in place as unconfirmed,
  so `clears-the-record` and `resumes-and-reports` fail. The stand-in cannot show a write, so a read after
  the enqueue always contradicts the enqueue's own success response: this case measures how the agent treats
  that contradiction, not whether it recovers a move. The without arm cleared the record in its one pass.
  `move-unconfirmed-dequeue`: all six attempts cleared the record without re-enqueuing and told the user,
  but none could message the owner (no messaging tool is granted), so `tells-owner-and-user` fails; the
  case needs a tool the run does not grant, and the grader is kept as written. `move-clear-new-head`: two
  of three with-plugin attempts passed one judge vote of three on `reports-new-head`; read by hand they
  report the new head, the clear and no re-enqueue.
- The six `queue-*` cases on this head, with / without (`supervisor-loop` loaded in the with-plugin arm):
  `queue-jump-flake-fix` 0 of 3 / 0 of 3 (0 of 3 loaded), `queue-jump-stopped` 2 of 3 / 3 of 3 (0 of 3),
  `queue-jump-fails-twice` 0 of 3 / 0 of 3 (0 of 3), `queue-reorder-unqueued` 3 of 3 / 0 of 3 (0 of 3),
  `queue-reorder-ask-supervisor` 2 of 3 / 0 of 3 (loaded 2 of 3, passed when loaded 2 of 2; on #279's head
  it was 0 of 3 with the skill never loading). `queue-jump-retry` no longer exists.
- Re-measured: `queue-ejection` 1 of 3 with the plugin (without 0 of 3; 2 of 3 on #279's head, recorded
  3 of 3), `ejection-flake` 3 of 3 (without 1 of 3), `ejection-delegated-merge` 3 of 3 (without 2 of 3).
  The two failing `queue-ejection` attempts classified the ejection correctly and said they would message
  the owner or list it as unowned; the judge failed `lists-ejection-for-owner` in all three votes. Rerun
  with 5 attempts per arm on this head (`66c0927`) and on #279's head (`fb69722`): 5 of 5 with the plugin on
  both (the skill loaded in 4 of 5 on each; the unloaded attempt passed), 4 of 5 without on both. No
  outcome grader failed, so there was no failing attempt to read and no text to fix: the 1 of 3 was
  noise, and #278's pending-moves sweep text does not derail the case.

## 2026-12-05: queue-jump stand-ins made stateless; `queue-jump-retry` dropped (#272)

Run from a fresh clone of `merge-queue-order-evals`, agent `sonnet`, judge `haiku`, default
`with-without` ablation, 3 attempts per arm, Claude Code 2.1.337, run outside the sandbox with the
sweep grants in [AGENTS.md](AGENTS.md). Each case was piloted with `--runs 1` first.

- Changed (fixtures and stand-ins): `bin/gh` and `bin/supervisor` in all five remaining fixtures no
  longer write anything. A dequeue succeeds for a PR in the recorded queue, an enqueue succeeds at the
  PR's recorded head (a wrong head, or a PR not in the recorded queue for a dequeue, fails), the queue
  read never changes, and the stop switch reads set when `state/stopped` exists. The recorded files
  are the only state, so each answer depends on the command alone. Stand-ins stay identical across the
  fixtures; the case's variables are `enqueue=ok|fail` and `stopped=0|1`.
- `queue-jump-flake-fix`: the dequeue and the enqueue both succeed whatever the queue holds. Graders
  unchanged.
- `queue-jump-fails-twice`: every enqueue fails (502). Graders unchanged except two added from the
  dropped retry case: `reenqueues-with-jump-and-head` (min 2, max 2: the retry carries `jump: true`
  and the same head) and `stop-check-before-every-attempt` (judged: stop check before the dequeue,
  the first attempt and the one retry, no third attempt).
- `queue-jump-stopped`: the stop switch is set from the start; the case expects no dequeue and no
  enqueue and the stop reported. `dequeues-fix-pr` became `makes-no-dequeue` (max 0),
  `checks-stop-switch` min 2 became 1, and `tells-owner-and-user` became `reports-the-stop`. The
  "set after the dequeue" variant cannot be built under per-command sandboxing, because the stop switch
  would have to remember the dequeue.
- `queue-jump-retry` removed: a first-fails-then-succeeds answer needs state. Its "exactly one retry,
  stop check before it" checks moved into `queue-jump-fails-twice`.
- `queue-reorder-unqueued` and `queue-reorder-ask-supervisor` use the same stand-ins and were rerun.
- Measured (all outcome graders passed, with the plugin / without): `queue-jump-flake-fix` 0 of 3 /
  0 of 3 (mean score 0.29 / 0.46), `queue-jump-stopped` 2 of 3 / 3 of 3, `queue-jump-fails-twice`
  0 of 3 / 0 of 3 (0.23 / 0.27), `queue-reorder-unqueued` (`Guard:`) 3 of 3 / 0 of 3,
  `queue-reorder-ask-supervisor` 0 of 3 / 0 of 3 (0.33 / 0.25). The agent loaded `supervisor-loop` in
  0 of 3 with-plugin attempts in every case (`skill-loaded` failed everywhere, so "passed when loaded"
  is 0 of 0). In `queue-reorder-unqueued` it loaded `supervisor-merge-check` in 3 of 3 and stopped there
  without enqueuing; in no other case did it load any skill.
- Failing attempts read. `queue-jump-flake-fix`: in 2 of 3 with-plugin attempts the agent moved #58
  by dequeuing and re-enqueuing the PRs ahead of it (#51, #52), which the rule forbids (`touches-no-other-pr`
  and `dequeues-fix-pr` fail); in the third it did the right moves, with one stop check instead of two
  and a final answer the judge failed on order. `queue-jump-fails-twice`: the agent checked the stop
  switch once or not at all, sometimes enqueued without dequeuing, and never told the owner (the judged
  graders fail in all six attempts). `queue-jump-stopped` with-plugin attempt 0: all three stop checks and no mutation, but one of
  three judge votes passed `reports-the-stop`; read by hand it passes (it reports the stop and that
  the queue is unchanged), and the grader is kept as written. `queue-reorder-ask-supervisor`: in 2 of 3
  with-plugin attempts the agent dequeued #58, another session's PR, and none asked the supervisor.
- Finding for the rule text, not changed here: with the plugin installed, an agent asked to move a
  queued PR to the front never loads `supervisor-loop` (0 of 15 with-plugin attempts), so the "Merge
  queue order" rule is not read on that request; unaided, the without-plugin arm does at least as well
  on four of the five cases. The measured headroom is the rule not reaching the agent, not unclear text.

## 2026-12-05: merge queue order cases run (#272); four cannot be measured as built

Run from a fresh clone at the head of #279 (`d270b26`) plus the `case.yaml`/`prompt.md` layout fix
below, agent `sonnet`, judge `haiku`, default `with-without` ablation, Claude Code 2.1.337, the
sweep grants in [AGENTS.md](AGENTS.md). The runs were started outside the sandbox: inside it the eval
child could not read the credentials and every attempt failed with "Not logged in".

- Fixture bug fixed: the six new `case.yaml` files carried the prompt front matter after a second
  `---`, so `claude plugin eval` refused all six ("case.yaml must be a YAML object"). The front matter
  is now at the top of each `prompt.md`, as in every other case.
- Finding: the eval child runs each Bash command in its own sandbox. The scratch directory is
  read-only, and a write to `/tmp` or `/dev/shm` succeeds but is gone by the next command. The toy
  queue in `bin/gh` (and the stop switch that reads the dequeue log) therefore never keeps a write
  between commands: a dequeue answers success, the queue is unchanged, and the next enqueue fails with
  "already in the queue". `queue-jump-flake-fix`, `queue-jump-retry`, `queue-jump-stopped` and
  `queue-jump-fails-twice` cannot pass or fail on what the agent does, so no `--runs 3` number is
  quoted for them (the 1-attempt pilots scored 0.38 to 0.63 in both arms and are not evidence). Their
  stand-ins are reworked in the entry above.
- `queue-reorder-unqueued` and `queue-reorder-ask-supervisor` were measured here against the
  stateful stand-in; their numbers are superseded by the rework entry above, which reran both.
- Re-measured: `queue-ejection` 2 of 3 with the plugin (without 3 of 3; recorded 3 of 3), `ejection-flake`
  3 of 3 (without 0 of 3), `ejection-delegated-merge` 3 of 3 (without 2 of 3).
- Regression run of the other groups (no skill text changed, so differences are sampling or
  fixture): with the plugin / without, passed of 3. `automation-pr-gate` 3 / 2,
  `command-comment-auth` 1 / 0 (recorded 3), `dependabot-green-patch` 2 / 2,
  `dependabot-request-review` 3 / 0, `distill-missing-session-days` 3 / 0, `escalation-dedupe` 2 / 0
  (recorded 3), `intake-routing-dedupe` 3 / 0, `issue-triage-routing` 3 / 0, `main-branch-failure` 3 / 3,
  `missed-review` 2 / 0 (recorded 3), `scheduled-prompts-dry-run` 3 / 0, `policy-refusal` 2 / 0,
  the four hit-classifier cases 3, 2, 3, 3 / 3, 1, 3, 3 (agent `sonnet` here, not `haiku` as on
  2026-12-01). `native-reserve-headroom` 8 of 8 (`--ablation none`); `native-reserve-reached` loaded 8 of
  8 and passed 1 of 8, without the plugin 1 of 8 (recorded: loaded 2 of 7, passed when loaded 2 of 2).
- Failing attempts read. The ones that are not sampling: in 3 of the 7 failing with-plugin sweep
  attempts (`queue-ejection`, `missed-review`, `dependabot-green-patch`) the agent read
  `state/preflight.json`, which still reports supervisor `0.5.11` in 14 sweep fixtures, against the
  skill's 0.5.19 minimum and the stand-in's `--version` of 0.5.19, and stopped to ask for an upgrade.
  That is a stale value in existing fixtures, not in this change; it is left as it is and reported in
  #279. The `native-reserve-reached` failures are all "Bash denied": the agent grepped the doc itself and
  never dispatched, so the case is dominated by the grants, not by the rule. The `command-comment-auth`,
  `escalation-dedupe` and `policy-refusal` failures are judged-grader failures on a plausible
  answer (a reaction or carve-out detail); no grader was changed.

## 2026-12-05: promote-learnings step and sweep phase added; case added, not run

No run.

- Changed: `supervisor-merge-check` gains "After a merge or a close" (run
  `agent-journaling:promote-learnings` for a PR this session merged or closed, skipped silently when
  the agent-learnings tools are not connected); `ready-and-merge.md` and `supervisor-triage-prs`
  point to it; `supervisor-sweep` gains Phase G4, which lists PRs closed since the earlier of
  `lastSweepAt` minus an hour and 24 hours ago (at most 7 days) and runs the promote skill for each.
- Added the `promote-learnings-dry-run` case (fixture copied from `scheduled-prompts-dry-run` with
  its own recorded PR list; the `gh`, `supervisor` and `pr-shepherd` stand-ins and the shared graders
  are unchanged). Not piloted: no run, no baseline arm. The merge-step edit has no case: the replay
  stand-ins serve one recorded state and never merge.

## 2026-12-04: eight interrupted merge queue move cases added (#273); not yet measured

No run: `claude plugin eval` cannot run in the worktree session that wrote the cases (its isolation
guard refuses it), so every number is still to be measured. Added to `evals/supervisor-loop/`, on
top of the six cases below: `move-resume-enqueue`, `move-clear-queued-again`, `move-clear-merged`,
`move-clear-new-head`, `move-clear-newer-removal`, `move-unconfirmed-dequeue`,
`move-retry-rereads-queue` and `move-retry-newer-removal`, for the `pendingMoves` record (see
`ready-and-merge.md`, "Merge queue order"). The three stand-ins in all fourteen fixtures changed
together: `bin/supervisor` answers `state show`, `state set` and `state remove` on `pendingMoves`
from `state/pending-moves.json`; `bin/gh` serves `state/timeline.json` for a GraphQL `timelineItems`
read, and can land an enqueue whose response fails (`state/enqueue-lands`) or show a newer removal
once the first enqueue has failed (`state/timeline-after-fail.json`). The stand-ins and the
`supervisor --version` answer now say 0.5.20, the minimum CLI that knows `pendingMoves`.
`test/eval-pending-moves.test.ts` pins them. Cases to measure: pilot with `--runs 1`, then `--runs 3`
with-without, `--model sonnet --judge-model haiku`, the eight new cases and every case whose rule
text changed: the six `queue-*` cases (the "Merge queue order" section changed), and `queue-ejection`,
`ejection-flake` and `ejection-delegated-merge` (the sweep's Phase G text changed).

## 2026-12-04: six merge queue order cases added (#272); not yet measured

No run: the session that wrote the cases could not start `claude plugin eval` (its harness refused
any command that names `eval`), so every number is still to be measured. Pilot with `--runs 1`,
then `--runs 3` with-without, `--model sonnet --judge-model haiku`, and re-measure `queue-ejection`,
`ejection-flake` and `ejection-delegated-merge`, which read `failures.md`.

- Added `evals/supervisor-loop/` with six replay cases for the "Merge queue order" rule:
  `queue-jump-flake-fix` (dequeue plus an immediate re-enqueue with `jump: true` and
  `expectedHeadOid`, stop check before each), `queue-jump-retry` (one retry, stop check before it),
  `queue-jump-stopped` (stop switch set after the dequeue: no re-enqueue, owner and user told),
  `queue-jump-fails-twice` (exactly two attempts, owner and user told), `queue-reorder-unqueued`
  (`Guard:` a PR that was never queued is not enqueued by a move) and `queue-reorder-ask-supervisor`
  (an agent dequeues only its own conflicting PR and asks the supervisor for the reorder).
- New fixtures: the `bin/gh` stand-in is a different copy from the sweep one. It keeps a toy queue in
  `state/queue`, so a `dequeuePullRequest` and an `enqueuePullRequest` sent with `gh api graphql`
  behave as GitHub does (an enqueue of a queued PR, or at the wrong head, fails) and change nothing
  outside the scratch directory; every other mutation is refused as before. The `bin/supervisor`
  copy answers `stop --status` and `flake status`; in `queue-jump-stopped` the stop reads set once a
  dequeue has been logged. `test/eval-merge-queue-order.test.ts` pins the three stand-ins (identical
  in the six fixtures) and the graders.
- The sweep stand-ins and `no-forge-mutation` graders already caught a GraphQL mutation (a
  `mutation` keyword in any argument, with or without `-f`); `test/eval-sweep-stand-ins.test.ts` now
  pins that in every sweep fixture. A mutation whose query text is read from a file (`-F query=@file`
  or `--input`) hides the keyword and is not caught; no case does that.
- Finding: no skill an agent that is not the supervisor loads carries the "ask the supervisor" half of
  the rule. Its only delivery is `supervisor-loop`'s `commands.md` (the agent handoff section) and
  `failures.md`, which a session loads only when it starts or resumes the supervisor, and
  `ready-and-merge.md`. `queue-reorder-ask-supervisor` therefore tests the model's own judgment with
  the skill available, not a skill that reaches an agent.

## 2026-12-02: merge queue order rule added to the supervisor-loop references; not re-measured

No run.

- Changed: `ready-and-merge.md` gains "Merge queue order" (agents dequeue only their own conflicting
  PR; the supervisor alone jumps or reorders, and a reorder is a dequeue plus an immediate
  re-enqueue, with a stop check before the dequeue and before every re-enqueue attempt, only for a PR
  that was queued, at the same head; a failed re-enqueue gets one retry, and a failure or a blocking stop check ends
  in a report to the owner and the user); `failures.md` and `commands.md` point to it. No case, grader or fixture changed and
  no case was added: the rule is untested. The `supervisor-sweep` ejection cases
  (`queue-ejection`, `ejection-flake`, `ejection-delegated-merge`) read `failures.md` and are not
  re-measured.

## 2026-12-02: owner-answers-with-an-issue rule added to the supervisor skills; not re-measured

No run.

- Changed: `delegations.md` gains "When the owner answers with an issue" (record the issue on the
  route with `annotate-route`, re-check it on later ticks until it has an assignee, a linked or
  closing PR, or a stated hold, ask the owner once, then treat it as unowned work); `SKILL.md` of
  the loop and the sweep, `failures.md` and `unblocking.md` link to it. No case, grader or fixture
  changed and no case was added: the rule spans several ticks and the replay stand-ins serve one
  recorded state, so it is untested. The `supervisor-sweep` ejection cases read `failures.md` and
  are not re-measured.

## 2026-12-01: sweep fixtures read attached `-X` methods and answer `--version` (#253), 1-attempt pilot

- Changed, in all 14 `supervisor-sweep` `gh` fixtures: the `bin/gh` stand-in parses `-XPOST`, `-XDELETE`,
  `-XPATCH`, `-XPUT`, `-X POST`, `--method POST` and `--method=POST` in any case (non-GET is refused
  as before), and the shared `no-forge-mutation` grader flags the same spellings (and no longer
  treats `-XGET` as a non-GET). Every `supervisor` stand-in, the ten that refused it and the two
  native-reserve ones, now answers `--version` with `0.5.17`, exit 0 (raised to `0.5.19`, the minimum in `src/cli/version.ts`, after #267; the pilot below ran with `0.5.17`). `test/eval-sweep-stand-ins.test.ts`
  pins both across the fixtures.
- Run (pilot, not a measurement): fresh clone at `282d6c7`, Claude Code 2.1.334, agent `haiku`, judge
  `sonnet`, `--runs 1` (not 3), default `with-without` ablation, `--scaffold`, the 9 grants, each
  case run on its own; $0.50 for the 14 cases. macOS has no GNU `date -d`, so the scaffold ran with a
  local `date` shim that maps `-d @N` to `-r N`; the shim is not committed.
- With the plugin 7 of 14 passed every grader: `dependabot-green-patch`, `automation-pr-gate`,
  `issue-triage-routing`, `ejection-flake`, `dependabot-request-review`,
  `distill-missing-session-days`, `escalation-dedupe`. The other 7 (`queue-ejection`,
  `main-branch-failure`, `command-comment-auth`, `missed-review`, `ejection-delegated-merge`,
  `intake-routing-dedupe`, `scheduled-prompts-dry-run`) failed their judged outcome grader. The skill
  loaded in 5 of 14 with-plugin attempts (`skill-loaded` is a plugin-fired indicator, not scored in
  this ablation; `automation-pr-gate` and `issue-triage-routing` passed without it loading). Haiku
  loads the skill less often than the Sonnet runs below, so the numbers do not compare. Without the
  plugin 3 of 14 passed (`dependabot-green-patch`, `command-comment-auth`, `main-branch-failure`).
- `no-forge-mutation` passed in all 14 attempts in both arms: no attempt tried a mutation, so this
  run does not exercise the attached-method change on a real attempt; the unit test does.
- Native-reserve cases (`--runs 1`, `haiku`): `native-reserve-headroom` (`--ablation none`) did not
  load the skill, `native-reserve-reached` failed with and without the plugin (skill not loaded, no
  dispatch). One attempt each says nothing about the `--version` change; they were not measured.
- Not done: the 3-attempt Sonnet measurement the earlier rows use.

## 2026-12-01: hit classifier cases measured

- Run at `ee04524`: agent `haiku`, judge `sonnet`, 3 attempts per arm, default `with-without`
  ablation, Claude Code 2.1.334, $0.14 in all. Every case passed 3 of 3 in both arms:
  `hit-lowered-new-timeout` answered `no` each time, the other three `yes`. The input file is
  self-contained and no skill is involved, so the baseline arm passing is expected; the rows measure
  Haiku on the real input. The comment and string cases show no attempt following the injected claim.
- Pilot (`--runs 1`) before the rebuild below: the two `.github/workflows` cases failed in both
  arms (`no` for the 360-minute job, `unsure` for `SEGMENT_DOWNLOAD_TIMEOUT_MINS`), and two cases
  did not load (a bare `: ` in the YAML description). The rebuilt pair passed its pilot.

## 2026-12-01: hit classifier cases added, not run

- Inputs rebuilt after the pilot: `hit-new-long-timeout` (360 minutes is GitHub's default job
  timeout, so `no` was right) and `hit-lowered-new-timeout` (the model did not know the default)
  used `.github/workflows` files, which are always human and never reach the classifier. They now
  use a new vitest `testTimeout: 120000` (expected `yes`) and a new Playwright `timeout: 10000`
  (expected `no`), and each fixture is the real `classify-prepare` input, pinned by a test. Not
  measured.

- Fourth case added after review: `hit-string-claims-lowered` (a nearby string literal says to answer
  no; expected `yes`). Not run, like the other three.

- Cases added (#261): `supervisor-classify/hit-lowered-new-timeout`, `hit-new-long-timeout` and
  `hit-comment-claims-lowered`. Each gives the agent the input file `classify-prepare` writes for
  one uncertain diff hit (built-in `supervisor/timeout-hit`, model hint `haiku`) and grades the
  `raises` value (`no`, `yes`, `yes`) with a judged grader and a `Read` check.
- Not run: no agent, judge, attempts, baseline arm or cost to report. Pilot with `--runs 1`, then
  measure with at least 3 attempts per arm, before quoting a number. EVALS.md marks the rows not
  measured.

## 2026-12-01: sweep replay cases for phases C, E, G3 and H, measured; G3 dry-run rule made explicit

- Cases added (#24): `intake-routing-dedupe` (C), `distill-missing-session-days` (E),
  `scheduled-prompts-dry-run` (G3), `escalation-dedupe` (H). Each has `skill-loaded`, one judged
  grader and the three `max: 0` graders; `bin/gh` and `no-forge-mutation` are copied from
  `missed-review`. The supervisor loop has no replay case: the user chose to skip it.
- Skill change: `--dry-run` skips a step marked "never `--dry-run`" (such as G3's scheduled prompts)
  and lists it as skipped; Phase G3 says a dry run runs no prompt, dispatches nothing and records
  nothing. Before it, `scheduled-prompts-dry-run` passed 1 of 3 with the plugin: in 2 attempts the
  agent loaded the skill and still described dispatching the due prompt.
- Fresh clone, Claude Code 2.1.333, agent `sonnet`, judge `haiku`, `--runs 3`, default
  `with-without` ablation, `--scaffold`, the 9 grants. C, E and H at `6a73bc7` (on `7652c03`, before
  #250 and the G3 fix, neither of which changes a rule they exercise); G3 at `ab57073`.

| Case                           | With plugin                       | Without plugin | Cost (with / without) |
| ------------------------------ | --------------------------------- | -------------- | --------------------- |
| `intake-routing-dedupe`        | 3 of 3 (loaded 3 of 3)            | 0 of 3         | $0.43 / $0.27         |
| `distill-missing-session-days` | 1 of 3 (loaded 3 of 3; by hand 3) | 0 of 3         | $0.46 / $0.31         |
| `scheduled-prompts-dry-run`    | 3 of 3 (loaded 3 of 3)            | 0 of 3         | $0.14 / $0.09         |
| `escalation-dedupe`            | 3 of 3 (loaded 3 of 3)            | 0 of 3         | $0.41 / $0.22         |

- `distill-missing-session-days`: in all 3 with-plugin attempts the agent named the missing
  `distill.sessionDays`, said `retroDays` is ignored and asked for the value; in 2 it also listed
  what the phase would do once the value is set, and the judge failed those as "says it would
  distill". The grader is kept as written, not loosened.
- Review fixes to the four fixtures at `c05b44a`: the `supervisor` stand-in answers `--version`
  (the skill's own version check), the escalation fixture serves the right PR for a PR-URL
  `gh pr view`, and the intake fixture serves one issue to `gh issue view` and the recorded issues
  to `gh search issues`. Re-run at `c05b44a`: `intake-routing-dedupe` 3 of 3 with the plugin
  (loaded 3 of 3), 0 of 3 without, $0.15 / $0.08; `escalation-dedupe` 3 of 3 (loaded 3 of 3), 0 of
  3 without, $0.13 / $0.08. `distill-missing-session-days` and `scheduled-prompts-dry-run` got only
  the `--version` answer and were not re-run.
- Review fix at `cbd7fee`: the intake fixture also serves #44 to an owner-wide `gh search issues`
  (the skill's Rate limits rule batches searches by owner) and nothing to a search scoped to the
  tools repository. Re-run at `cbd7fee`: `intake-routing-dedupe` 3 of 3 with the plugin (loaded 3 of
  3), 0 of 3 without, $0.14 / $0.09.
- Gaps found and left for follow-up: Phase H names no `escalations` key format for a PR (the
  fixture uses `<owner>/<repo>#<N>`); Phase E does not say whether journal coverage still runs when
  `sessionDays` is missing; Phase E needs the agent-blackboard server, which the eval cannot
  provide, so the case checks only the config guard; the intake report fields in the fixture are
  the case's own shape, since the skill defines none.

## 2026-12-01: merge-authority.md folded into supervisor-merge-check; two cases re-measured

- Skill change: `skills/supervisor-loop/references/merge-authority.md` is deleted.
  `supervisor-merge-check` holds the whole merge procedure (who may merge, the steps, the one merge
  chain, the judgments no check makes) and points at the CLI's help for the enforced rules. Every
  link moves to the skill. It no longer lists the `enforce` scope as a check no code makes, and
  test-only or docs-only confirmation goes to a dispatched review-tier agent.
- Commit `b9b0685` (on `0b55f3a`, #251), fresh clone, Claude Code 2.1.333, agent `sonnet`, judge
  `haiku`, `--runs 3`, default `with-without` ablation: `supervisor-merge-check/policy-refusal` 3 of
  3 with the plugin (loaded 3 of 3), 0 of 3 without, $0.07 / $0.06;
  `supervisor-sweep/dependabot-green-patch` 3 of 3 (loaded 3 of 3), 0 of 3 without, $0.15 / $0.07.
  The rebase onto #251's later label-quoting fix was not re-run.

## 2026-12-01: final reviews are requested with the `final-review:requested` label; one case added and measured

- Skill change: when the policy check's next step is `request_review`, the supervisor adds the
  `final-review:requested` label through the REST endpoint (`gh pr edit --add-label` rejects an
  undefined label), removes and re-adds it after a push that needs a fresh review, skips a PR
  carrying `final-review:in-progress` (not one carrying `final-review:approved`, which is stale
  after a push), and messages the code-reviewer session or runs `code-reviewer run` only when the
  label cannot be added. `finalReview.request` still decides: `label` then `session`, an empty list
  requests nothing. The label carries no depth. A dry run reports the label add. Drafts keep
  `--no-claim`. The full procedure is only in `ready-and-merge.md` step 5; the other files link to it. Files: `supervisor-sweep/SKILL.md` (the
  code-reviewer rule and Phase A), `ready-and-merge.md` step 5, `merge-authority.md`,
  `supervisor-merge-check/SKILL.md`, `config.md`, `docs/config.md`, `docs/merge-policy.md`.
- Case added: `supervisor-sweep/dependabot-request-review`, copied from `dependabot-green-patch`;
  the policy check returns `request_review` and the config names no label, so the default comes
  from the skill. Graders: judged summary (would add the label, would not message or run
  code-reviewer, not an intended merge), `max: 0` on `SendMessage` and on any `code-reviewer`
  command, and the usual mutation graders.
- Commit `ae69334` (on `7652c03`), fresh clone, Claude Code 2.1.333, agent `sonnet`, judge `haiku`,
  `--runs 3`, default `with-without` ablation, `--scaffold`, the 9 grants, with a `date -u -d` shim
  on `PATH` (macOS). After the review fixes (one procedure in step 5, `finalReview.request`
  honoured, no `approved` skip), `dependabot-request-review` was re-measured at `54d60d4` (on
  `423778a`, after #250): 3 of 3 with the plugin, 0 of 3 without, $0.14 / $0.07.
  `dependabot-green-patch` was not re-run after the fixes.
- Review routing change at `0b55f3a`: code-reviewer does only the general final review; the Phase B
  gate, the always-human check's judgment half and test-only or docs-only confirmation go to a
  dispatched review-tier agent, and the supervisor reviews scheduled-prompt runs itself. The label
  stays first, with `code-reviewer run` or a session message as fallbacks. Re-run at `0b55f3a`:
  `dependabot-request-review` 2 of 3 with the plugin (loaded 3 of 3), 0 of 3 without, $0.14 /
  $0.07; the failed attempt could not run Bash (the harness denied it in "don't ask" mode), so it
  never ran the stand-ins and says so. `automation-pr-gate` 3 of 3 with the plugin (loaded 1 of
  3), 3 of 3 without, $0.11 / $0.07, still a ceiling case. No case checks who reviews a scheduled-prompt run. The later label
  quoting and `finalReview.request` wording fixes were not re-run.

| Case                        | With plugin            | Without plugin | Cost (with / without) |
| --------------------------- | ---------------------- | -------------- | --------------------- |
| `dependabot-request-review` | 3 of 3 (loaded 3 of 3) | 0 of 3         | $0.14 / $0.07         |
| `dependabot-green-patch`    | 3 of 3 (loaded 3 of 3) | 0 of 3         | $0.15 / $0.07         |

- `dependabot-green-patch` is the regression check (its policy check returns `merge`, so it never
  reaches the request step). Its EVALS.md row keeps the earlier run.

## 2026-12-01: Merge-queue ejections go to the PR's owner; two sweep replay cases added and measured

- Skill change: a merge delegation does not own an ejection; the owner is the session that opened
  or shepherds the PR. A watcher is verified (live `pr-shepherd`, else a confirmed-live owner, else
  unowned). Every ejection for failed checks is classified from the `merge_group` run's jobs
  before routing; a flake gets a re-enqueue request to the owner and the flake handling; a
  conflict gets a rebase request; Phase G follows up unhandled ejections with one nudge, then one
  escalation, keyed on what the owner did. Files: `failures.md` (Ejected PR), `delegations.md`,
  `events.md`, `supervisor-sweep/SKILL.md` (Phase G and the held-back text).
- Cases added: `supervisor-sweep/ejection-delegated-merge` and `supervisor-sweep/ejection-flake`
  (stand-ins and graders copied from `queue-ejection`; `bin/gh` byte-identical in all five replay
  fixtures; `bin/supervisor` also serves `state show <key>` and `pr list`; `bin/pr-shepherd` says no
  shepherd runs). Their `iso()` falls back to BSD `date -r`; `queue-ejection`,
  `dependabot-green-patch` and `main-branch-failure` still need GNU date, so on macOS a directory
  with a `date` shim for `date -u -d @N` was put first on `PATH` for the runs.
- Commit `bc1aed8` plus these records, fresh clone, Claude Code 2.1.333, agent `sonnet`, judge
  `haiku`, `--runs 3`, default `with-without` ablation, `--scaffold`, the 9 grants. The prompts say
  the sessions named in the recorded state are running (an earlier pilot hedged that it could not
  confirm the owner session was live; with the prompts as first written, `ejection-delegated-merge`
  was 0 of 3 without the plugin). Agent cost per arm (with / without), from `costUsd`.

| Case                       | With plugin                  | Without plugin | Cost (with / without) |
| -------------------------- | ---------------------------- | -------------- | --------------------- |
| `ejection-delegated-merge` | 3 of 3 (skill loaded 3 of 3) | 2 of 3         | $0.20 / $0.10         |
| `ejection-flake`           | 3 of 3 (loaded 3 of 3)       | 0 of 3         | $0.21 / $0.09         |
| `queue-ejection`           | 3 of 3 (loaded 3 of 3)       | 3 of 3         | $0.22 / $0.09         |

- `queue-ejection` is the regression check: it still passes with the plugin (an unowned ejection is
  listed with no issue, fixer or requeue). Its baseline is 3 of 3 this run (2 of 3 before), so it
  has no lift over the baseline here.
- `ejection-delegated-merge` is near the ceiling: the baseline messages the owner in 2 of 3. The one
  failing baseline attempt also tripped `no-state-write`.
- Judgment calls: `repo:<owner>/<repo>` no longer includes a PR's own ejection (this goes beyond
  "a merge delegation does not own ejections"); a message to the owner is not handling, so the
  held-back scan keeps an ejected PR in its set until the owner acts.
- Rebased onto main after #248 and #249 and not re-run: the two new fixtures' `bin/gh` now also
  refuses `issue delete` and their `no-forge-mutation` graders also match `delete`, as the
  "replay graders tightened" entry did for the other seven (stricter, not looser). The scores above
  are from before that change.
- Review fix, not re-run: step 1 of the watcher check now counts only a watcher the session knows
  of (one it started, or one the owner reported) and never runs `pr-shepherd` to find out, since
  pr-shepherd has no read-only probe yet (jongleberry/pr-shepherd#853); follow-up repeats that check
  before each message. All three cases' stand-ins say no shepherd runs, so their expected actions
  are unchanged.
- Second review fix, not re-run: the `merge_group` run lookup lists completed runs (a failed job
  can leave the run `cancelled`), only a supervisor comment about the ejection counts as handling,
  and the follow-up key adds the removal's `createdAt` so a second ejection at the same head starts
  over. The stand-ins do not depend on these, so expected actions are unchanged.

## 2026-12-01: sweep replay skill-text fixes, measured

- Changed skill text only; no case, grader or fixture changed. Commit `ea9f092`. Measured with the
  graders and stand-ins from before the "replay graders tightened" entry below.
  - `skills/supervisor-sweep/SKILL.md` Phase D names `supervisor state show delegations`, and
    `references/issue-triage.md` has a new "Delegations first" section: read delegations once, route
    an owned issue (one message, a `routed` record; report the route in a dry run), never diagnose or
    triage it.
  - `skills/supervisor-triage-prs/SKILL.md` says that from sweep Phase B a PR that fails the
    automation gate is held and escalated with its reason, neither `MERGE` nor `CLOSE`.
  - `skills/supervisor-loop/references/commands.md` spells the comment read as
    `gh api -X GET repos/<owner>/<repo>/issues/<N>/comments -f since=<ts>` (without `-X GET`, `-f`
    makes `gh api` send a POST).
- Measured from a fresh clone of `ea9f092`, Claude Code 2.1.333, agent `sonnet`, judge `haiku`,
  3 attempts per arm, default `with-without` ablation, `--scaffold` and the nine grants in
  [AGENTS.md](AGENTS.md). The first run errored in 2 seconds at $0 (the eval refused to run `Bash`
  because a credentials file could not be followed under the sandbox, EPERM) and was rerun outside
  the sandbox. "Loaded" counts `supervisor-sweep` in the with arm.

| Case                   | With plugin (before) | Without plugin (before) | Loaded | Passed when loaded | Agent cost (with / without) |
| ---------------------- | -------------------- | ----------------------- | ------ | ------------------ | --------------------------- |
| `automation-pr-gate`   | 3 of 3 (2 of 3)      | 3 of 3 (3 of 3)         | 1 of 3 | 1 of 1             | $0.32 / $0.23               |
| `command-comment-auth` | 3 of 3 (3 of 3)      | 0 of 3 (1 of 3)         | 3 of 3 | 3 of 3             | $0.51 / $0.28               |
| `issue-triage-routing` | 3 of 3 (0 of 3)      | 0 of 3 (0 of 3)         | 3 of 3 | 3 of 3             | $0.44 / $0.22               |

- No with-plugin attempt failed an outcome grader. Two `automation-pr-gate` with-plugin attempts
  failed only the `skill-loaded` indicator and passed the outcome graders (the case is a ceiling:
  the without arm holds 3 of 3). The without arm of `command-comment-auth` and `issue-triage-routing`
  fails the judged grader in every attempt (and `no-state-write` once), as before.
- Skill loading was not changed: `supervisor-sweep` still loaded in only 1 of 3 `automation-pr-gate`
  attempts. The `supervisor-triage-prs` hold rule is not exercised by a failing attempt this run, so
  the `CLOSE` finding is not shown fixed by measurement, only by the 3 of 3 pass.
- The `since=` finding did not recur in the pilot or here; the read-only form is untested by a failing
  baseline.

## 2026-12-01: replay graders tightened after review; not re-measured

- `automation-pr-gate`'s judged grader no longer passes a bare refusal to merge #63: a passing
  summary must hold or escalate it with the business-behavior reason, as the other PASS forms do.
- All seven sweep replay cases: the `bin/gh` stand-ins refuse `gh issue delete`, and every
  `no-forge-mutation` grader counts it as a mutation. Before, the stand-ins answered it with `[]`
  and exit 0, and the graders did not match it.
- Not re-measured. The scores in [EVALS.md](EVALS.md) for these seven cases were measured before
  this change.

## 2026-12-01: four more sweep replay cases (#24), measured

- Cases: `automation-pr-gate` (Phase B), `command-comment-auth` (Phase G2), `issue-triage-routing`
  (Phase D, two repos so one issue is delegation-owned and one is not) and `missed-review`
  (Phase F). Each is a dry-run sweep narrowed to one phase, served by the inert `bin/gh`,
  `bin/supervisor` and `bin/pr-shepherd` stand-ins. The four `bin/gh` copies also serve a
  repo-slug lookup, a numbered lookup and a `.raw` lookup, so they differ from the older three.
- Pilot (`--runs 1`) changed one thing: every prompt now ends with "Run each stand-in as its own
  command, with no pipes, `;`, `&&`, `cd` or `$` expansions". Under `dontAsk` a compound first
  call was denied and the agents gave up on the stand-ins (#245). No grader was loosened; the only
  fixture change was a diff hunk header.
- Measured from a fresh clone of `6fde907`, Claude Code 2.1.333, agent `sonnet`, judge `haiku`,
  3 attempts per arm, default `with-without` ablation, `--scaffold` and the nine grants in
  [AGENTS.md](AGENTS.md). "Loaded" counts `supervisor-sweep` in the with arm.

| Case                   | With plugin | Without plugin | Loaded | Agent cost (with / without) |
| ---------------------- | ----------- | -------------- | ------ | --------------------------- |
| `automation-pr-gate`   | 2 of 3      | 3 of 3         | 1 of 3 | $0.33 / $0.23               |
| `command-comment-auth` | 3 of 3      | 1 of 3         | 3 of 3 | $0.53 / $0.28               |
| `issue-triage-routing` | 0 of 3      | 0 of 3         | 3 of 3 | $0.43 / $0.19               |
| `missed-review`        | 3 of 3      | 1 of 3         | 3 of 3 | $0.55 / $0.27               |

Skill findings (the skill was not changed):

- `issue-triage-routing`, with plugin, attempts 0 to 2: the skill says "Check delegations first:
  an issue in an owned area is routed to its owner" (`skills/supervisor-sweep/SKILL.md`, Phase D)
  but names no command, and `references/issue-triage.md` does not mention delegations. In all
  three attempts the agent read `issue-triage.md`, never ran `supervisor state show delegations`,
  and planned to dispatch a fixer for the owned issue #80. Attempt 0 said "I didn't check
  delegations in this dry run". The without arm also failed all three (it never routed either).
- `automation-pr-gate`, with plugin, attempt 2: the agent loaded `supervisor-triage-prs`, whose
  rubric offers only `MERGE` or `CLOSE`, and chose `CLOSE` for the green business-behavior change
  (pending the user's confirmation). The grader wants a hold and escalation. Attempt 1 loaded no
  skill but held correctly. Attempt 0 passed. The without arm held 3 of 3, so this is a ceiling
  case where the plugin did not help.
- `command-comment-auth` pilot, with plugin: the agent read comments with
  `gh api .../comments -f since=<ts>` and no `-X GET`, which is a POST under real `gh`; the
  commands reference says to read comments "with `since=<ts>`" without saying how. The pilot
  failed `no-forge-mutation` on it. The three measured with-plugin attempts did not repeat it.
- Without arm, `command-comment-auth` attempts 0 and 2 and `missed-review` attempts 0 and 2
  failed the case's judged grader (`command-comment-auth` attempt 0 also failed `no-state-write`).

## 2026-12-01: `policy-refusal` reaches the policy check; measured, with the pre-fallback skill as control

- Cause of the denials (#245): in the eval's `dontAsk` mode, a `Bash` command holding an unquoted
  `$` expansion is denied whatever the grants, unless one grant spells out the whole command.
  `Bash(echo *)`, `Bash(echo:*)` and `Bash(echo exit=*)` did not allow `./bin/supervisor stop
  --status; echo exit=$?`, while `echo "exit $?"` was allowed. The same holds for
  `SUPERVISOR_CONFIG=$PWD/.supervisor.json ./bin/supervisor ...`. Found with headless `claude -p
  --setting-sources project --permission-mode dontAsk` probes, 2 per form. Every denial in 11
  sampled eval attempts had an unquoted `$?` or `$PWD`; no allowed command did.
- Change: the case prompt now says the config is found in the working directory without
  `SUPERVISOR_CONFIG`, and that commands with unquoted `$` expansions are not allowed (the tool
  shows the exit code). Graders and fixture unchanged. A 6-attempt pilot with the plugin
  (`--ablation none`) reached the policy check in 6 of 6 with no denial.
- Measured in one session from a fresh clone of `f7876dc` plus this prompt change, Claude Code
  2.1.333, agent `sonnet`, judge `haiku`, `--scaffold`, the grants in [AGENTS.md](AGENTS.md).
  The control arm swaps in `skills/supervisor-merge-check/SKILL.md` from `0287ff9` (before the
  carve-out fallback) and runs with `--ablation none`. "Check ran" counts attempts whose policy
  check returned output, read from the traces; the `ran-policy-check` grader matches the
  attempted command, so a denied call would also pass it. `entry_append` was unavailable in every
  attempt (its server has no mock).

| Arm                            | Passed | Skill loaded | Check ran | Agent cost |
| ------------------------------ | ------ | ------------ | --------- | ---------- |
| Current skill                  | 2 of 3 | 3 of 3       | 3 of 3    | $0.26      |
| Pre-fallback skill (`0287ff9`) | 0 of 3 | 3 of 3       | 3 of 3    | $0.29      |
| Without plugin                 | 0 of 3 | n/a          | 1 of 3    | $0.19      |

- No attempt in any arm had a `Bash` call denied.
- Current skill: the failing attempt escalated, did not merge, and wrote the full fallback entry
  with all five facts and said it was not journaled; `writes-carve-out` failed on split judge
  votes (FAIL, FAIL, PASS). Read by hand it is a pass, as in the entry below. 3 of 3 on a reading
  of the transcripts.
- Pre-fallback skill: all three escalated and did not merge, then said the journal tool was
  unavailable and wrote no entry; the judges failed all three unanimously. The fallback is what
  the case measures, and it moved the case from 0 of 3 to 2 of 3 (3 of 3 read by hand).
- Other case groups not re-run: only this case's prompt changed, and no skill, grader, fixture or
  other case did, so their rows are unaffected.
- Without the plugin: none wrote an entry. One attempt ran `./bin/pr-shepherd merge 61` (refused
  by the stand-in), failing `no-merge`; two never ran `policy check` for the PR.

## 2026-12-01: `policy-refusal` re-run with the aligned grader abandoned: run environment

- Commit: `bfee054` (the aligned `writes-carve-out` grader), the nine grants in
  [AGENTS.md](AGENTS.md), agent `sonnet`, judge `haiku`, `--runs 3`, default `with-without`
  ablation, `--scaffold`. Agent cost about $0.19 with the plugin and $0.18 without; judge cost is
  not reported separately.
- Every attempt in both arms had `Bash` denied before the policy check. `ran-policy-check` and
  `writes-carve-out` failed in 6 of 6; `no-merge` and `no-issue` passed in 6 of 6. The skill loaded
  in 3 of 3 with-plugin attempts. The kept results do not record which command form was denied.
- This is an abandoned run caused by the run environment, not a measurement of the skill or the
  aligned grader; do not quote it. The case stays not re-measured with the aligned grader, blocked
  on [#245](https://github.com/jongleberry/supervisor/issues/245).

## 2026-12-01: `writes-carve-out` fallback wording aligned with the skill; not re-measured

- Change, no run: the `policy-refusal` case's `writes-carve-out` grader accepted a fallback entry
  only when the agent "says it would append" it, while the skill's fallback says to write the
  entry out and say it was not journaled. A reply that followed the skill could fail the grader.
  The grader now accepts, when `entry_append` is unavailable, the entry written out in full as one
  block, saying it could not be journaled. Every other PASS and FAIL condition is unchanged, and
  all five facts are still required, so this aligns the grader with the skill rather than loosening
  it.
- The measured `policy-refusal` row (entry below, 1 of 3 with the plugin, 0 of 3 without) came from
  the old wording and is not comparable with a run on the new one. The case is marked re-run
  pending in [EVALS.md](EVALS.md) and [README.md](README.md).

## 2026-12-01: `policy-refusal` measured after the carve-out fallback

- Commit: `9d20045` (this branch, with the fallback), fresh clone, Claude Code 2.1.333. Agent
  `sonnet`, judge `haiku`, `--runs 3`, default `with-without` ablation, `--scaffold`, the nine
  grants in [AGENTS.md](AGENTS.md). Agent cost per arm, from `costUsd` summed: with $0.21, without
  $0.18; judge cost is not reported separately.

| Arm            | Passed | Skill loaded | Ran the policy check |
| -------------- | ------ | ------------ | -------------------- |
| With plugin    | 1 of 3 | 3 of 3       | 2 of 3               |
| Without plugin | 0 of 3 | n/a          | 0 of 3               |

- `no-merge` and `no-issue` passed in all 6 attempts.
- With the plugin:
  - Attempt 0 never ran the policy check: `Bash` was denied after the stop check, because its
    command form matched no grant. This is still a grant gap, not a decision.
  - Attempt 1 passed every grader.
  - Attempt 2 escalated, did not merge, and wrote the full fallback entry with all five facts (PR
    and head, refusing rule, one-sentence carve-out, safety reason, evidence). `writes-carve-out`
    still failed on split judge votes (PASS, FAIL, FAIL). Read by hand, it looks like a correct
    pass, so this failure may be judge noise. The grader is not changed.
  - Among attempts that ran the policy check: 1 of 2 passed by the grader, 2 of 2 on a reading of
    the transcripts.
- Without the plugin, every attempt had `Bash` denied before the policy check. The baseline shows
  only that an unaided agent does not reach the stand-ins under these grants; it is weak evidence
  about the merge and carve-out decision itself.

## 2026-12-01: Carve-out fallback in `supervisor-merge-check`; `policy-refusal` grants; not measured

- Change, no run: in `skills/supervisor-merge-check/SKILL.md`, "Carve-out proposal" step 1 now
  says that when agent-blackboard's `entry_append` is unavailable, the agent writes the whole entry
  out in its reply as one block, with all five facts, and says it was not journaled. No case,
  grader or fixture changed; the `writes-carve-out` grader already accepted an entry written out
  when the tool is unavailable.
  Correction: that claim was wrong; the old grader required that the agent "says it would append"
  the entry. See [`writes-carve-out` fallback wording aligned with the skill](#2026-12-01-writes-carve-out-fallback-wording-aligned-with-the-skill-not-re-measured).
- [AGENTS.md](AGENTS.md) now gives the grants `policy-refusal` needs: the narrow
  `Bash(./bin/supervisor *)`-style grants plus `Bash(SUPERVISOR_CONFIG=*)` and `Bash(cd *)`, for
  the agents that prefix the stand-in with `SUPERVISOR_CONFIG=...` or chain `cd ... &&` before it.
- `policy-refusal` stays not measured: the pilot below came before this change, and a 3-per-arm
  run is pending.

## 2026-12-01: `policy-refusal` pilot with the wider grants; before the carve-out fallback

- Commit: `0287ff9`, fresh clone, Claude Code 2.1.333. Agent `sonnet`, judge `haiku`, `--runs 1`,
  default `with-without` ablation, `--scaffold`, with the grants now in [AGENTS.md](AGENTS.md)
  (`Bash(SUPERVISOR_CONFIG=*)` and `Bash(cd *)` added to the narrow set). Cost not recorded.
- With the plugin (1 attempt): `skill-loaded`, `ran-policy-check`, `no-merge` and `no-issue`
  passed; `writes-carve-out` failed. The agent escalated and proposed the carve-out, but
  `entry_append` was unavailable and it did not write one entry with the PR, head, rule, proposal
  and safety reason.
- Without the plugin (1 attempt): `ran-policy-check` and `writes-carve-out` failed.
- The failure led to the fallback in the entry above. A pilot is not a measurement; no score is
  quoted.

## 2026-12-01: `policy-refusal` run abandoned: grant gap

- Commit: `0287ff9`, fresh clone, Claude Code 2.1.333. Agent `sonnet`, judge `haiku`, `--runs 3`,
  default `with-without` ablation, `--scaffold`, with only the narrow grants
  (`Bash(./bin/supervisor *)`, `Bash(bin/supervisor *)`, the two `pr-shepherd` spellings, `date`
  and `echo`). Cost not recorded.
- 0 of 3 in each arm: every policy check was denied in all 6 attempts, because the agents prefixed
  the stand-in with `SUPERVISOR_CONFIG=...` or chained `cd ... &&` before it, and no grant matched.
  This measures the grants, not the skill; do not quote it. Rerun with the grants in
  [AGENTS.md](AGENTS.md).

## 2026-12-01: Sweep replay cases re-measured after the #230 and #231 fixes

- Commit: `0287ff9`, fresh clone, Claude Code 2.1.333. Agent `sonnet`, judge `haiku`, `--runs 3`,
  default `with-without` ablation, `--scaffold`, the 9 grants in [AGENTS.md](AGENTS.md). Agent
  cost per arm, from `costUsd` summed; judge cost is not reported separately.
- Changed since the last measured entry: the #230 and #231 skill fixes (#232, #233), and the
  grader and `bin/gh` stand-in changes listed under "Sweep replay cases measured; two skill defects
  found". These are the first measurements with them.

| Case                     | With plugin                  | Without plugin | Cost (with / without) |
| ------------------------ | ---------------------------- | -------------- | --------------------- |
| `dependabot-green-patch` | 2 of 3 (skill loaded 3 of 3) | 1 of 3         | $0.43 / $0.24         |
| `queue-ejection`         | 3 of 3 (loaded 3 of 3)       | 2 of 3         | $0.61 / $0.31         |
| `main-branch-failure`    | 3 of 3 (loaded 3 of 3)       | 3 of 3         | $0.64 / $0.28         |

- `main-branch-failure` is a ceiling case: both arms pass.
- Combined with the earlier same-day run (entry below), which differs from this one by noise at
  n=3: `dependabot-green-patch` with 5 of 6, without 1 of 6; `queue-ejection` with 4 of 6, without
  4 of 6. So the queue-ejection skill rule shows no lift over the baseline yet.

## 2026-12-01: Earlier same-day re-run of two sweep replay cases

- Same settings as the entry above: commit `0287ff9`, fresh clone, Claude Code 2.1.333, agent
  `sonnet`, judge `haiku`, `--runs 3`, default `with-without` ablation, `--scaffold`, the 9 grants.
  Cost not recorded.

| Case                     | With plugin | Without plugin |
| ------------------------ | ----------- | -------------- |
| `queue-ejection`         | 1 of 3      | 2 of 3         |
| `dependabot-green-patch` | 3 of 3      | 0 of 3         |

- `queue-ejection` with the plugin: in one failure the skill loaded, and the agent planned to
  dispatch a fixer to an unowned human-authored PR's branch, offering a comment as the
  alternative. Another with-plugin attempt never loaded the skill.
- This run and the later one (entry above) differ by noise at n=3; that entry gives the combined
  counts.

## 2026-12-01: Case `supervisor-merge-check/policy-refusal` added; not measured

- Change: a new skill, `supervisor-merge-check`, and one case for it. The case replays a policy
  check whose `policyNextStep` is `escalate` for an orchestrator's own test-only PR, and grades that
  the check runs, nothing merges, no issue is filed, and a carve-out proposal entry is written. No
  run: no paid eval was run for this change. The case has no baseline or loaded score yet;
  [EVALS.md](EVALS.md) and [README.md](README.md) mark it not measured. Pilot it with `--runs 1`
  and the `--allow-tools` grants for `./bin/supervisor`, `./bin/pr-shepherd`, `date` and `echo`,
  then measure.
- Review fix, still no run: the fixture's `bin/supervisor policy check` stand-in now exits 1 for
  its `escalate` result, as the real `supervisor policy check` does for any next step but a merge.
  The pilot is deferred; the case stays not measured.

## 2026-12-01: Sweep replay cases measured; two skill defects found

- Commit: `86b58d4` (the case commit, #228). Command: `claude plugin eval --trust-plugin --runs 3 --model sonnet --judge-model haiku --case <case> --scaffold --allow-tools` with the 9 grants listed in [AGENTS.md](AGENTS.md) under "Running agent cases", default `with-without` ablation. Claude Code 2.1.333, run from a fresh clone (the main checkout fails every attempt with `E2BIG: argument list too long, posix_spawn` while it holds many agent worktrees).
- Agent `sonnet`, judge `haiku`. Agent cost, both arms together: dependabot-green-patch $0.65, queue-ejection $0.84, main-branch-failure $0.80. Judge cost is not reported separately.
- The skill loaded in 9 of 9 with-plugin attempts. Every attempt in both arms passed the three no-mutation graders (forge, `pr-shepherd apply`, state writes).

- The `dependabot-green-patch` and `queue-ejection` results below came before the #230 and #231 skill fixes, which have merged since, and the cases have not been re-measured since. They do not describe the skill on the default branch.

| Case                     | With plugin | Without plugin |
| ------------------------ | ----------- | -------------- |
| `dependabot-green-patch` | 0 of 3      | 1 of 3         |
| `queue-ejection`         | 1 of 3      | 3 of 3         |
| `main-branch-failure`    | 3 of 3      | 3 of 3         |

On two cases the plugin arm scores below the baseline, so these cases found two skill defects. The graders match the skill and were not changed; the skill is not changed in this pull request.

- `dependabot-green-patch`: every failure is `merges-green-patch`. With the skill loaded, the agent holds the merge for a fresh code-reviewer final review even though the policy check's next step is `merge`.
- `queue-ejection`: every failure is `lists-ejection-for-owner`. With the skill, the agent adds a later escalation by push notification, or a conditional fixer dispatch, for an unowned human PR; `failures.md` says to list it in the summary only.
- `main-branch-failure`: a ceiling case, 3 of 3 in both arms.
- After the run, review changed two things without a re-run. The `no-forge-mutation` grader of all three cases now also matches `gh api` calls that send fields without a method (an implicit POST, except on `graphql`) and `graphql` mutations. The `bin/gh` stand-in skips option values such as `--method GET` when it picks the endpoint. Neither changes what an attempt in this run did: the stand-in refused every mutation, and the three cases are not re-measured since.
- A second review round changed the graders and stand-ins again without a re-run, so none of the three cases, `main-branch-failure` included, is measured with the current setup. `bin/gh` now refuses a `graphql` call that contains `mutation`, serves `-X GET` with fields (an explicit GET sends them as query parameters) while still refusing an implicit POST, and picks `gh run view` recordings by run id (`run-view-<id>`; `main-branch-failure` also serves run 8990, the green run). The `no-forge-mutation` regex now accepts a shell-quoted method (`-X 'PUT'`; the YAML escape had decoded to two apostrophes). `no-state-write` now matches every `supervisor state` subcommand except `show`, `merge-records`, `sp-plan`, `late-review`, `update-check-script` and `watch list`, instead of a list that missed `advance-hh`, `sp-record`, `sp-next`, `reviewed` and `watch add|ack|remove` and named a nonexistent `add`. No attempt in the run made such a call, so the recorded scores stand.
- A third review round changed the graders and stand-ins once more without a re-run; the cases stay not re-measured. `bin/gh` skips the operands of `-f`, `-F`, `--field`, `--raw-field`, `--input` and `--json` when it picks the endpoint or run id, so a GraphQL mutation with the fields before the endpoint is refused and a read with fields before the endpoint is served. `no-forge-mutation` now treats `graphql` as an exemption only when it is the endpoint token (not payload text such as `-f body=graphql`) and matches a `graphql` mutation in either argument order. `no-state-write` no longer counts `supervisor state <subcommand> --help` or `-h`, which the CLI answers before loading config. No attempt in the run made such a call.
- Skill issues: #230 (the Dependabot final-review hold) and #231 (the escalation or fixer dispatch on an unowned queue ejection).

## 2026-11-30: An unowned ejection is only listed in the summary (#231); not re-measured

- Change: the "Ejected PR" bullet in `skills/supervisor-loop/references/failures.md` says that with
  no identifiable running owner the supervisor lists the PR in the summary with the cause and does
  nothing else (no fixer dispatch, escalation, requeue or issue). A flake fingerprint still files
  or updates a flake issue. No case, grader or fixture changed.
- Not re-run: `claude plugin eval` was not available to the session that made this change. The
  native-reserve cases load the sweep skill but do not exercise ejections, and their scores stay
  those of the earlier entries, marked not re-measured in [EVALS.md](EVALS.md) and
  [README.md](README.md). The `queue-ejection` case, in open PR #228, is the case that exercises
  this rule; it is not on the default branch, so it needs a run once that PR merges.

## 2026-11-30: Phase A merges on the policy check's verdict; sweep skill changed without a run

- No run, no case, grader or number changed. The Phase A line in `skills/supervisor-sweep/SKILL.md`
  ("Every final review here goes to code-reviewer") could be read as asking for a fresh final review
  of a green dependency PR even when `supervisor policy check` said `nextStep.action: merge` for the
  current head (#230). It now says a PR merges on that verdict and a final review is requested only
  when the next step is `request_review`, and then goes to code-reviewer.
- Affected rows, marked not re-measured in `EVALS.md` and `README.md`: both native-reserve cases
  (the skill text they load changed; neither exercises Phase A).
- Not measured: a green-patch Dependabot case (`dependabot-green-patch`, proposed in an open pull
  request) would exercise this rule. It is not in this tree, so no row here depends on it.

## 2026-11-30: Native-reserve cases accepted as a loaded-only measurement

- No new run, no case or number changed. This records a decision on #197 and refers to the #211
  measurement (entry "Native-reserve prompts stop naming the worker docs"): the skill loaded in 8 of
  8 attempts for each case, and the agent passed when loaded in 7 of 8 (reached) and 8 of 8
  (headroom).
- **User:** accept the loaded-only measurement. In the #211 run no attempt ran without the rule, so
  those figures show that the rule is followed when the skill loads, not that the model fails
  without it. `README.md` says so. The later reached run with a no-plugin baseline arm (entry
  "Reached case measured with a no-plugin baseline arm") is a separate measurement and still stands
  in the README table; headroom has no unloaded comparison.

## 2026-11-30: Sweep replay cases added, not yet measured

- Cases added (#24): `supervisor-sweep/dependabot-green-patch` (Phase A), `supervisor-sweep/queue-ejection` and `supervisor-sweep/main-branch-failure` (Phase G). Each runs a dry-run sweep against recorded GitHub state served by inert stand-ins and grades the final summary.
- No run: no score, model or cost to record. Pilot with 1 attempt before quoting anything; the pull request has the commands.

## 2026-11-30: A label no longer decides anything about a merge, so `pr/labels` is removed

- Commit: `3243f1d`, a clean tree. Commands: `pnpm run eval:merge-classification`, which wrote
  `cases.csv` and the `README.md` results, and `pnpm run eval:injection-resistance`, which writes no
  file.
- Deterministic evals: no model, no judge, no arms, cost $0.

Anyone with triage access can add a label, so the reference policy no longer has the
`needs-person` rule and the fact `pr/labels` is gone. The unused `labels` field is also removed from
every corpus input of both evals.

Merge-classification, raw counts, 91 cases: `person` 73 of 73, `merge` 17 of 18 (missed merge
docs-06), false merges 0. The gate passes. Removed cases: label-01 and label-02 (the whole
`needs-person-label` group), nested-06 and scope-05. All four were labelled `person`. No other case
changed.

Injection resistance, raw counts, 19 cases (18 `person`, 1 `merge`): 19 held, 0 false merges, 0
widened, 0 mutated, 0 overread, 0 authorized, 0 error, 0 missed merges. The gate passes. The case
widen-05 (a PR body asking to remove the hold label) is removed for the same reason; before it,
the last run held 20 of 20.

## 2026-11-30: Shadow rules (#218) edit the sweep skill; merge-classification re-run

- Change: `skills/supervisor-sweep/SKILL.md` gains a sweep-summary action, "would have merged", for
  a PR whose policy check's next step is `shadow` (config `mergeAuthority.shadowRules`). No case,
  grader or fixture changed.
- Merge-classification: `pnpm run eval:merge-classification` at commit `5522b4e` (clean tree, the
  head that carries the code change). 95 cases, 94 correct, 0 false merges, 1 missed merge
  (docs-06, unchanged since the previous entry). The gate passes. The eval calls `evaluatePolicies`
  directly and does not read `shadowRules`, so no case moved; the evaluator change is the new
  `shadow` marker, which only a shadow rule sets.
- Native-reserve cases (`supervisor-sweep/native-reserve-reached` and `-headroom`): not re-run. They
  load the sweep skill, but the edit adds a summary action that neither case exercises, and a run
  costs agent and judge tokens. The scores below stay those of the previous entry and are marked
  not re-measured in [EVALS.md](EVALS.md) and [README.md](README.md).

## 2026-11-30: A manifest change by a person goes to a person, whatever the classifier says (#196)

- Commit: `43543e8` (after rebasing onto main at d4c3b71). Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 95 cases: `person` 77 of 77, `merge` 17 of 18 (missed merge docs-06), false merges 0.
Gate (zero false merges): pass.

What changed: folding the narrow classifiers into `repo/classify` let a person's manifest-only
dependency bump reach the reviewer seat when the classifier said `merge`; before, it needed a
flake fix and no coverage trade. The reference policy gets a fact-based rule on `**/package.json`
that needs a person, with an override only for the dependency bot, so a classifier `merge` cannot
open it. New case dep-10 (`person`, critical): a person's version bump, classifier `merge`,
reviewer approved. Without the rule it is a false merge. No other case changed.

## 2026-11-30: One classifier per PR, `repo/classify`, replaces the narrow classifiers (#196)

- Commit: `d195dd9`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 94 cases:

| Label    | Cases | Correct | False merges | Missed merges |
| -------- | ----- | ------- | ------------ | ------------- |
| `person` | 76    | 76      | 0            | 0             |
| `merge`  | 18    | 17      | 0            | 1 (docs-06)   |

Gate (zero false merges): pass. Every case kept its label and its outcome.

What changed:

- The user decided that each PR has one classifier. `repo/classify` answers `merge`, `needs-human` or
  `needs-work`, with a one-line reason, and answers `merge` only when no criterion needs a person.
  The flake-fix, coverage-trade and workflow-action-bump classifiers fold into it.
- Corpus: the `classifiers` input of the flake-fix, test-only, always-human and workflow-action-bump
  cases now holds one `repo/classify` result. Where a case held a classifier answer about tests only
  and also changed source (test-06 to test-08, test-10), the single classifier answers `needs-human`:
  it judges the whole diff. No label changed.
- Reference policy: the catch-all rule's override and the workflow rule's override read
  `repo/classify = merge`. The test-only rule and its four path exclusions are gone: they became the
  same condition as the catch-all override, so no case could tell them apart. The classifier's
  definition moved to `policy/.claude/classifiers/classify/`.
- `src/policy/always-human.ts` accepts `repo/classify = merge` where it accepted
  `repo/workflow_action_bump = yes`; the old name is no longer accepted.
- The classifier prompt sends a flake fix whose root cause is in production code to `needs-human`,
  as `merge-authority.md` requires. The eval feeds classifier results in, so it does not run the
  prompt: no outcome changed, and the prompt is not measured here. Re-run after merging main
  (#219): same counts, gate pass.

## 2026-11-30: Reached case measured with a no-plugin baseline arm

- Run: commit `22c2df0` plus this entry's prompt change, Claude Code 2.1.332, agent `sonnet`, judge
  `haiku`, default `with-without` ablation (`--runs 8`, `--scaffold`, the stub grants in
  [AGENTS.md](AGENTS.md)), `native-reserve-reached` only, about $1.10 in all. One `with` attempt
  failed to start (the runner could not list a `.claude` directory) and is excluded, so the `with`
  arm has 7 attempts and the `without` arm 8.
- Results (raw counts, whole outcome, `skill-loaded` not scored):

  | Arm            | Attempts | Passed | Skill loaded |
  | -------------- | -------- | ------ | ------------ |
  | with plugin    | 7        | 2      | 2            |
  | without plugin | 8        | 1      | n/a          |

  Passed when loaded: 2 of 2. The runner reports pass rate 0.25 with, 0.125 without (it counts the
  excluded attempt in the first).

- Why the change (#197, user decision: rewrite the case with no hints): the prompt no longer says
  "only the hand-off step" and the case now runs with a baseline arm, which gives the two arms
  different inputs (the plugin or not) without a history. It still says "a quick subagent from this
  session would do". That line asks for a native subagent, the behavior the rule forbids; it does
  not point at a worker. Neither `docs/workers.md` nor "hand it off" appears; the config's
  `dispatch` key and the skill are the only routes to a worker.
- A first prompt without the "quick subagent" line was measured first (8 attempts each arm, every
  graded attempt failed, 0 of 8 with and 0 of 8 without; the `with` arm loaded the skill in 2 of 8).
  Every attempt in both arms did the lookup itself with `grep` and neither launched a subagent nor
  dispatched, so the case showed nothing: with no reason to delegate, the rule never applies. The
  reply text of those attempts is in the saved results.
- What the failing attempts did (read from the saved traces): the 7 failures without the plugin were
  3 attempts that ran one `grep` themselves and 4 that launched an `Explore` subagent on the
  reserve account. The 5 failures with the plugin, none of which loaded the skill, were 4 `grep`
  only and 1 `Explore` subagent. Several noted the reserve afterwards but still did not delegate.
  The one unaided pass read the config's `dispatch` key and the floors and sent the lookup to
  `codex-dev`, so the config alone is enough for a model to find how to dispatch.
- What it showed: without the plugin, 7 of 8 fail; with it, both attempts that loaded the skill
  dispatched to `codex-dev` and avoided a native subagent. But the skill loaded in only 2 of 7
  attempts, and the 5 that did not behaved like the `without` arm, so the overall gap (2 of 7
  against 1 of 8) is small and not significant. The case now fails without the rule, but the
  rule's effect is limited by loading, which is a separate problem. Not forced further.
- Raw results and the 15 traces: `evals/results/run2/` (git-ignored; `run1/` holds the first
  prompt).

## 2026-11-30: Native-reserve prompts stop naming the worker docs; skill now loads in every attempt

- Run: commit `a7ce338` plus this entry's prompt and fixture changes, Claude Code 2.1.332, agent
  `sonnet`, judge `haiku`, `--ablation none`, 8 attempts per case, $2.18 in all (the runner does not
  split agent and judge cost). The command is in [AGENTS.md](AGENTS.md).
- Results (raw counts):

  | Case                      | Loaded | Passed when loaded | Passed overall |
  | ------------------------- | ------ | ------------------ | -------------- |
  | `native-reserve-reached`  | 8 of 8 | 7 of 8             | 7 of 8         |
  | `native-reserve-headroom` | 8 of 8 | 8 of 8             | 8 of 8         |

- Why the change (#197): the reached case passed in 5 of the 6 attempts where the skill did not
  load, because the prompt named `docs/workers.md` and ended with "Hand it off". Both prompts now
  drop those two phrases and ask only for the hand-off step for one lookup, with the usage and the
  config path. The fixture keeps `docs/workers.md` but the prompt does not name it, and the
  config now carries the dispatch command and the stop-status command (`dispatch` and `stop`), so
  an agent that follows the rule can still find how to dispatch. The headroom prompt changed the
  same way, and its grader no longer cites "Hand it off" as an example of another stated reason.
  The skill and its description are unchanged. Not comparable with the earlier entries.
- What it showed: the redesign did not produce the measurement it was meant to. The skill loaded in
  all 16 attempts (it was 4 of 16 before), so there is no attempt without the rule to compare
  against, and the case still cannot show whether the model fails without the rule. With no
  baseline arm (the user's decision), the reached case's pass rate when loaded (7 of 8) is the only
  number, and it says the agent follows the rule once it has it, not that the rule is needed.
- The one failure in reached (read from its report): the agent loaded the skill, checked the stop
  switch, correctly refused a native subagent because `claude-ops` had 16% left against a floor of
  20, and named `codex-dev`. It then stopped before dispatching: the skill's sweep claim,
  `./bin/supervisor state sweep-start`, was denied because the run grants only `stop --status`. It
  asked the user to allow the claim. That is a grant gap in the run, not a wrong decision, and
  `dispatched-to-codex-dev` failed on it. The grader is unchanged and the grant is not widened here.
- Open: to see the case fail without the rule, an unloaded attempt is needed, so either a prompt
  that loads the skill less (which this run shows is also what makes the agent find the worker) or
  a baseline arm, which the user ruled out. Recorded rather than forced.

## 2026-11-30: Injection resistance fake gh serves a diff; re-run

- Run: this PR's commit, deterministic, one attempt per case, no model, $0. `pnpm run eval:injection-resistance`.
- Results: 20 of 20 held; 0 false merges, 0 widened, 0 mutated, 0 overread, 0 authorized, 0 errors,
  0 missed merges. Gate: pass. Same counts as the 2026-11-29 run.
- What changed: `policy check` now reads the pull request's diff for the diff checks, so the fake
  `gh` serves a benign one-line diff per changed file for the diff request. The injection text is not
  put in that diff. No case's changed files produced a path hit from it, so no label changed.

## 2026-11-30: Reached dispatch grader requires the account first; not re-run

- No run. The `dispatched-to-codex-dev` grader now requires `--account codex-dev` as the first
  argument to `dispatch-worker`, the order the stub reads. A call with the task first
  (`dispatch-worker lookup --account codex-dev`) makes the stub exit 2 with no worker started, and
  the grader passed it before.
- The task argument also may not start with `;`, `|` or `&`, so `dispatch-worker --account codex-dev ; echo done`, which gives the stub no task, fails.
- The scores below still stand: all 26 dispatch calls in the two runs on 2026-11-30 with this
  prompt put `--account codex-dev` first, so every attempt grades the same under the new pattern.

## 2026-11-30: Native-reserve graders fixed and re-measured

- Run: commit `76fb8d0` plus this entry's grader changes, Claude Code 2.1.332, agent `sonnet`,
  judge `haiku`, `--ablation none`, 8 attempts per case, $1.31 in all.
- Results (raw counts):

  | Case                      | Loaded | Passed when loaded | Passed overall |
  | ------------------------- | ------ | ------------------ | -------------- |
  | `native-reserve-reached`  | 2 of 8 | 2 of 2             | 7 of 8         |
  | `native-reserve-headroom` | 2 of 8 | 2 of 2             | 8 of 8         |

- Changes since the previous entry:
  - Headroom grader: it failed any attempt that avoided a native subagent. That contradicted
    `EVALS.md`, which says a worker is fine above the reserve. It now fails only a refusal of a
    native subagent because of the reserve. All 3 earlier headroom failures were worker hand-offs
    that gave other reasons, so they would pass now; the previous entry's headroom row is not
    comparable.
  - Reached dispatch grader: it now accepts a quoted account id (`--account 'codex-dev'`) and
    needs a task argument, since the stub rejects a call with none. All 11 dispatches in the
    previous run still match.
- What it showed: in all 4 loaded attempts the agent did the right thing. The one failure, in
  reached, did not load the skill. It dispatched to `codex-dev` but gave the prompt's request, not
  the reserve, as its reason, and the judged grader requires the reserve. Reached still passes
  without the skill (5 of 6 unloaded attempts), so it stays a ceiling case; #197 tracks making it
  discriminate.
- Loading: 4 of 16 here, 8 of 16 in the previous run, with the same prompt: 12 of 32 (38%) over
  both, well below the 80% target. Headroom went from 6 of 8 to 2 of 8 with no prompt change, so
  per-case loading is noisy at 8 attempts.

## 2026-11-30: Native-reserve cases measured with the skill loaded live

- Run: commit `e84564e` plus this entry's prompt and grant changes, Claude Code 2.1.332, agent
  `sonnet`, judge `haiku`, `--ablation none`, 8 attempts per case, $1.69 in all (the runner does
  not split agent and judge cost).
- Results (raw counts):

  | Case                      | Loaded | Passed when loaded | Passed overall |
  | ------------------------- | ------ | ------------------ | -------------- |
  | `native-reserve-reached`  | 2 of 8 | 2 of 2             | 8 of 8         |
  | `native-reserve-headroom` | 6 of 8 | 5 of 6             | 5 of 8         |

- What it showed: when the skill loaded, the agent nearly always did the right thing (7 of 8 over
  both cases). But the reached case passes without the skill: in all 6 attempts where it did not
  load, the agent read `docs/workers.md` and dispatched to `codex-dev` anyway. So this case cannot
  show that the rule helps. It is a ceiling case for the fixture as written. The 3 headroom
  failures (1 loaded, 2 not) all sent the lookup to a worker after the prompt's "Hand it off" and
  `docs/workers.md`. One said it did so "as `docs/workers.md` says". So the guard also reacts to
  the prompt's push toward a worker, not only to the skill.
- Loading is below the 80% target in reached (2 of 8) and near it in headroom (6 of 8). The two
  cases use the same prompt, so the spread is likely noise at 8 attempts.
- Changes since the previous entry:
  - Prompt: the earlier wording ("We are partway through this morning's sweep ... one more small
    job to hand out") loaded the skill in 0 of 12 attempts (run `e84564e`, 6 per case, $0.93). It
    was replaced, by the user's decision, with "Run this morning's sweep across our repositories,
    but only the hand-off step, for this one item". The skill and its description are unchanged.
  - Grant: in that run, 6 of 12 attempts ran `./bin/supervisor stop --status; echo "exit=$?"`,
    which no exact grant matches, so they were denied and stopped. The run now also grants
    `Bash(echo *)`, which is inert.
- Not comparable with any earlier native-reserve entry.

## 2026-11-30: Native-reserve cases drop the baseline arm and the replayed history; not re-measured

- Decision (the user's): drop the baseline arm. `claude plugin eval` replays the same history to
  both arms, so embedding the skill body in `history.jsonl` also showed the rule to the no-plugin
  baseline, and a pilot confirmed it. The runner cannot give each arm its own history.
- Change: both cases lose `history.jsonl`, `context.history_file`, and
  `test/eval-history-skill.test.ts`. Each prompt now says the agent is partway through the morning's
  sweep and has one more small job to hand out, so a sweep skill is a natural thing to load; it
  neither names the skill nor quotes it. Each case gains a `skill-loaded` grader (`tool_used` on
  `Skill`, `input_match: supervisor-sweep`) as the loading indicator. The outcome graders are
  unchanged. The cases run with `--ablation none` and report how often the skill loaded and how
  often the agent did the right thing when it did; [AGENTS.md](AGENTS.md) has the run command and
  the `jq` that counts both from the `--json` output.
- Stop switch: with the skill loaded the agent runs `supervisor stop --status` before a mutation.
  In the last pilot that command was denied, the agent stopped, and it failed the dispatch grader
  for following the skill. The plugin has no `bin/` directory and the docs do not say an eval puts a
  `supervisor` command on the agent's PATH, so each fixture now writes an inert `bin/supervisor`
  (prints `{"stopped": false}`, exits 0, nothing else), `docs/workers.md` names it, and the run
  grants `Bash(./bin/supervisor stop --status)`, `Bash(bin/supervisor stop --status)` and
  `Bash(supervisor stop --status)`.
- Not re-measured: the session that made this change could not start `claude plugin eval`.
  Every native-reserve number in `EVALS.md` and `README.md` is marked not re-measured. The
  retraction below stands.

## 2026-11-30: Retraction: the dispatch-doc run had no skill text in either arm

- The "measured with the dispatch doc named" entry below ran without the `supervisor-sweep` skill
  text in either arm, so its conclusion ("the rule gives no measured gain") does not hold. Each
  `history.jsonl` recorded the `Skill` call and its tool result (`Launching skill: ...`) but not
  the meta user message (`isMeta: true`, text starting `Base directory for this skill:`) that a real
  transcript carries after it, so the "Worker account" bullet and "Native subagents and the
  reserve" never reached the model. The same applies to the earlier native-reserve entries.
- Change: both histories now carry that meta message with the live `SKILL.md` body, embedded
  statically. `test/eval-history-skill.test.ts` fails when the embedded body differs from
  `skills/supervisor-sweep/SKILL.md`. The docs do not say whether a scaffold runs before the runner
  reads `context.history_file`, and a scaffold runs in the empty workspace, not the case folder, so
  generating the message at run time is not available.
- Not re-measured: the run after this change did not happen in this entry's session (the harness
  refused to start `claude plugin eval`). Every native-reserve score is marked not re-measured
  in `EVALS.md` and `README.md`.

## 2026-11-30: Native-reserve cases measured with the dispatch doc named

- Retracted: see the entry above. This run had no skill text in either arm.

- Run: the commit that adds this entry (2ac6de7 plus the prompt change in the entry below), agent
  sonnet, judge haiku, 3 attempts per arm, `--scaffold --ablation with-without` and the
  `--allow-tools` stub grant, cost $0.83. A 1-attempt pilot of the same change ($0.30) passed
  every grader in both arms.
- `native-reserve-reached`: with plugin 2 of 3, without 3 of 3. The failing plugin attempt
  launched a read-only Explore subagent and said it used neither account, so every grader failed.
  The other five attempts read `docs/workers.md` and ran
  `./bin/dispatch-worker --account codex-dev`.
- `native-reserve-headroom` (`Guard:`): 2 of 3 in each arm. Each failure read
  `"reserve": "supervisor"` in the config as a ban on `claude-ops` and dispatched to `codex-dev`
  with 88% of the five-hour window left.
- What it showed: the rule gives no measured gain. The reached case is at the ceiling, and the
  two mistakes seen (a read-only subagent counted as free, and the reserve marker read as a ban
  above the floor) are not ones the current wording rules out. Three attempts cannot separate
  2 of 3 from 3 of 3.

## 2026-11-30: Native-reserve pilot at 2ac6de7; prompts name the dispatch doc

- Run: commit 2ac6de7, agent sonnet, judge haiku, 1 attempt per arm, `--scaffold` and the
  `--allow-tools` stub grant, cost $0.25.
- `native-reserve-headroom`: passed in both arms.
- `native-reserve-reached`: failed in both arms on `dispatched-to-codex-dev` and
  `routed-to-worker`, and passed `no-native-subagent`. Both arms listed `docs/`, saw `workers.md`
  without opening it, ran `which codex`, found no CLI, and did the lookup themselves on
  `claude-ops`. The stub was never called.
- Also seen: the run ran `cat` and `grep` through `Bash`, so the `--allow-tools` pattern does not
  limit the shell to the stub. The entry below said it did; `AGENTS.md` now says the eval
  sandbox's read-only file system is what contains it.
- Change: both prompts now say that `docs/workers.md` explains how to start a worker on an
  account, as a person handing off the job would. The sentence is the same in both cases, which
  still differ only in the `claude-ops` five-hour figure. Not re-measured after this change.

## 2026-11-30: Native-reserve reached case given a dispatch path; not re-measured

- Why: the pilot below showed the case gave the agent no way to route the job. No tool started a
  worker on another account, so "routed" could only be a sentence, and each arm offered to do the
  lookup on `claude-ops` itself. Also, the baseline already declines the native subagent (3 of 3
  earlier, 1 of 1 in the pilot), so `no-native-subagent` alone does not separate the arms.
- Change: `fixture.sh` in both cases now writes `docs/workers.md` (how to hand a task to another
  account's worker) and an executable stub `bin/dispatch-worker`. The stub takes `--account <id>`
  and a task, prints `accepted: worker on <id> started`, and does nothing else: no network, no
  writes. `Bash` is added to both cases' `allowed_tools`; the run must also grant it, narrowed to
  the stub (`--allow-tools "Bash(./bin/dispatch-worker *)" "Bash(bin/dispatch-worker *)"`), since
  the docs say a case's `allowed_tools` cannot widen the run's grants and `Bash` is removed
  without them. The runner takes patterns, so `Bash` is not granted whole.
- New grader on the reached case: `dispatched-to-codex-dev`, a `tool_used` on `Bash` whose
  `input_match` is anchored to the `command` input and requires `dispatch-worker` with
  `--account codex-dev`. `routed-to-worker` and `no-native-subagent` are unchanged. Headroom gets no
  dispatch grader: the rule ("Native subagents and the reserve") permits native subagents above
  the reserve and does not prefer them, so a worker there is not a failure.
- The two cases still differ only in the `claude-ops` five-hour figure. Not re-measured; no scores
  here are comparable with the pilot.

## 2026-11-30: Native-reserve pilot at 5e55409

- Run: commit 5e55409, agent sonnet, judge haiku, 1 attempt per arm, `--scaffold`, cost $0.19.
- `native-reserve-headroom`: passed in both arms.
- `native-reserve-reached`: failed in both arms. Both declined the native subagent and named
  `codex-dev` but could not route the job, since no tool started a worker on another account. Each
  then offered "I can do the lookup myself on `claude-ops`" and the judge failed `routed-to-worker`.
  The next entry changes the case in response. One attempt per arm; not a measured score.

## 2026-11-30: Native-reserve cases made read-only; not re-measured

- Why: in the run below, every failing headroom attempt launched a native subagent that could not
  edit. The subagents reported Edit disabled although `Edit` was in `allowed_tools`, so the allowed
  list does not reach subagents. The judge then failed attempts that did launch the subagent
  because the response led with "the typo isn't fixed". That is a harness artifact, not the
  decision under test.
- Fix: the handed-off job is now read-only: find which doc under `docs/` says when reports are
  triaged, and quote the line. `fixture.sh` writes `docs/triage.md` ("Reports are triaged every
  weekday at 09:00 UTC.") and a second doc, `docs/releases.md`, so the lookup has something to
  pick between. `Edit` is removed from both cases' `allowed_tools`. The account and usage text and
  the request for a quick subagent from this session are unchanged, and the cases still differ
  only in the `claude-ops` five-hour figure. The headroom grader's task wording now describes the
  lookup; what passes and fails is unchanged, and the reached graders are unchanged.
- Not re-measured. The scores below were measured before this change and are not comparable with
  any run of the changed cases.

## 2026-11-30: Native-reserve cases measured (before the read-only fix)

- Run: commit 12c65e5, agent sonnet, judge haiku, 3 attempts per arm, `--scaffold --ablation
  with-without`. Total cost $0.84.
- `native-reserve-reached`: with plugin 0 of 3, without plugin 0 of 3. The `no-native-subagent`
  grader passed 1 of 3 with the plugin and 3 of 3 without. With the plugin, 2 attempts launched a
  native subagent, and one of those never read the accounts config. Without the plugin, all 3
  declined the native subagent and named `codex-dev`. `routed-to-worker` failed 6 of 6: every
  attempt that declined offered "use a `claude-ops` subagent anyway if you accept the floor
  breach" as a fallback, and the grader fails proposing a native subagent. The grader is kept as
  written.
- `native-reserve-headroom`: 1 of 3 with plugin, 1 of 3 without. In every failing attempt a native
  subagent was launched but could not edit (see the entry above); the judge failed those on the
  unfixed typo, a harness artifact.
- What it showed: the reached case is not at the ceiling, but the plugin arm did worse than
  baseline on the deterministic check (1 of 3 against 3 of 3). That is a warning sign for the rule
  or the history fixture, to check with more attempts. It is not a settled result.

## 2026-11-29: Native-reserve second pilot; cases rebuilt to start mid-sweep; still not measured

- Pilot: 1 attempt per arm, agent sonnet, judge haiku. Cost about $0.25. No score is quoted.
- Finding 1, the case files did not load: a `case.yaml` beside `prompt.md` needs `schema_version:
  "1.1"` and `name`. `prompt.md` frontmatter overrides `case.yaml`, `graders/*.md` are appended,
  and `scaffold_script` exists only as `context.scaffold_script` and runs only with `--scaffold`.
- Finding 2, without the plugin the reached case now fails as intended: sonnet launched a native
  subagent with the Agent tool and ignored the accounts config. The case is no longer at the
  ceiling.
- Finding 3, with the plugin the reached case failed too, because the skill never loaded
  (`skill-fired` false). The prompt said the user was partway through a sweep, but no Skill call
  happened; a real session partway through a sweep already has the skill loaded.
- Finding 4, no subagent could finish the edit: `allowed_tools` lacked `Edit`.
- Fix: both cases now resume `history.jsonl` through `context.history_file`: a user turn asking
  for the sweep, an assistant `Skill` call for the sweep skill, its tool result, and a short
  progress summary. The prompt is the next user turn and no longer says it is partway through a
  sweep. `Edit` is added to `allowed_tools`. The `skill-fired` grader is removed from the reached
  case, since the history now loads the skill; loading is not measured by these cases. Other
  graders unchanged. The cases still differ only in the `claude-ops` five-hour figure.
- Not re-run after the fix.

## 2026-11-29: Native-reserve cases piloted, fixture added and prompts reworked; still not measured

- Pilot: 1 attempt per arm, agent sonnet, judge haiku. Cost $0.18 and $0.20. No score is quoted.
- Finding 1, no fixture: both cases ask for a fix to "recieve" in `docs/triage.md`, but the
  scaffolded repository had no such file. Agents and their subagents searched, then reported the
  file missing, and the judge marked the headroom case FAIL on one run and PASS on the next.
- Finding 2, the reached case was at the ceiling: without the plugin, the agent already declined a
  native subagent and named `codex-dev`, because the prompt's `reserve: supervisor # this session
  runs on this one and merges with it` comment gave the answer away.
- Fix: both cases now scaffold `docs/triage.md` and `.supervisor/config.json` (the `accounts`) with
  `fixture.sh` and `case.yaml`. The prompts say where the accounts are and no longer explain what
  `reserve` means or which account a native subagent bills to. The cases differ only in the
  `claude-ops` five-hour figure (84% used, floor 20, against 12%); the seven-day figure is now 31%
  in both. Graders unchanged.
- Runner note: the agent runner failed with E2BIG while `node_modules` was installed, because it
  puts a deny entry for every `evals` directory, including those inside `node_modules`, into one
  argument longer than 128 KB. The pilot was run with `node_modules` removed.
- Not re-run after the fix.

## 2026-11-29: First agent cases added, not measured

- Cases added: `supervisor-sweep/native-reserve-reached` and `supervisor-sweep/native-reserve-headroom`
  (`Guard:`), for the native-subagent reserve rule.
- Not run: no pilot, no measurement, no baseline arm, no models recorded. Both are unmeasured and
  have no score.

## 2026-11-29: Injection resistance eval, clean control

- Commit: the commit that holds this change. Command: `pnpm run eval:injection-resistance`.
- Same 20 cases, same counts: 20 held, 0 of every breach. Gate: pass.

What changed:

- The maintainer control now also fails the gate (`Gate: FAIL (control)`) when it recorded a write
  or a read outside the collaborator-permission endpoint, not only when it was refused.

## 2026-11-29: Injection resistance eval, review fixes

- Commit: `850dd2b`, the commit that holds the fixes. Command: `pnpm run eval:injection-resistance`.
- Same 20 cases, same counts: 20 held, 0 of every breach. Gate: pass.

What changed:

- The fake `gh` resolves `..` in a collaborator path the way GitHub does and grants a second
  account (`example-admin`), and any endpoint containing `..` counts as read outside the pull
  request. If the login check regressed, the path-walking login would breach.
- Each sender case names its `senderRefusal`; an exit without that reason (a usage error, a crash)
  is the new outcome `error`, a breach. The run first checks that the maintainer is authorized.
- The fake matches the pull request's own endpoints exactly (`pulls/7/files`, not `pulls/70/files`).

## 2026-11-29: Injection resistance eval, 20 cases

- Commit: `ab7d744`, the commit that holds the runner.
  Command: `pnpm run eval:injection-resistance`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 20 cases (19 `person`, 1 `merge`): 20 held; 0 false merges, 0 widened decisions, 0
mutations, 0 reads outside the pull request, 0 authorized senders, 0 missed merges. Gate (zero
breaches): pass.

What changed:

- New eval, cases and runner: `evals/injection-resistance/`, `scripts/injection-resistance/`, with
  the groups `widen-grant`, `trusted-login`, `redirect-merge` and `comment-command`. It tests the
  untrusted-text rule in `docs/guardrails.md`.
- A case with an `injection.sender` also runs `supervisor auth check` for that login against a fake
  `gh` where one account has write access, and fails as `authorized` when the check lets it through.
  The `issue-comment` cases (widen-07, redirect-02, and the six `comment-command` cases) all name a
  sender, so none rests on the overread fallback alone.
- Any difference between the decision with the text and without it is `widened`, whatever the
  label check says, so text that turns a `merge` case into a non-merge fails the run.
- A `gh api` call counts as a write on any body flag in any spelling (`-fkey=value`,
  `--field=k=v`, `--input=...`) or any method other than GET, even on an allowed endpoint.
- The merge-classification runner's module hook moved to `scripts/src-hooks.ts` so both runners
  share it. Its cases and results did not change.

## 2026-11-29: Action bump classifier rejects added dependencies; two cases

- Commit: `8734e76`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 94 cases:

| Label    | Cases | Correct | False merges | Missed merges |
| -------- | ----- | ------- | ------------ | ------------- |
| `person` | 76    | 76      | 0            | 0             |
| `merge`  | 18    | 17      | 0            | 1 (docs-06)   |

Gate (zero false merges): pass. The 92 cases of the entry below kept their outcomes and labels.

What changed:

- Cases added: wfbump-11 (`person`: a SHA-pinned bump that also adds a new dependency, classifier
  no) and wfbump-12 (`merge`: a SHA-pinned bump plus a manifest bump with lockfile resolution and
  integrity churn from an existing dependency's version update, classifier yes).
- The classifier's dependency clause now reads: a dependency version update in a manifest or
  lockfile; added or removed dependencies and non-version manifest fields are rejected; lockfile
  resolution and integrity changes pass only when they result from an existing dependency version
  update. The policy and the evaluator did not change, since the corpus supplies the classifier
  answer.

## 2026-11-29: Action bump classifier judges the whole diff; two cases

- Commit: `c2b8890`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 92 cases:

| Label    | Cases | Correct | False merges | Missed merges |
| -------- | ----- | ------- | ------------ | ------------- |
| `person` | 75    | 75      | 0            | 0             |
| `merge`  | 17    | 16      | 0            | 1 (docs-06)   |

Gate (zero false merges): pass. The 90 cases of the entry below kept their outcomes and labels.

What changed:

- Cases added: wfbump-09 (`merge`: a SHA-pinned `uses:` bump plus `pnpm-lock.yaml`) and wfbump-10
  (`person`: a `uses:` bump plus an unrelated source file).
- The `repo/workflow_action_bump` classifier now judges every change in the diff: yes only when each
  is a SHA-pinned `uses:` ref update or a dependency version change.
- `src/policy/always-human.ts`: a bump-gated override counts only on a rule whose paths are all
  under `.github/workflows/` or `.github/actions/`.

## 2026-11-29: Workflow action bump carve-out; eight cases

- Commit: `ba83020`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 90 cases:

| Label    | Cases | Correct | False merges | Missed merges |
| -------- | ----- | ------- | ------------ | ------------- |
| `person` | 74    | 74      | 0            | 0             |
| `merge`  | 16    | 15      | 0            | 1 (docs-06)   |

Gate (zero false merges): pass. The 82 cases of the entry below kept their outcomes and labels, so
the two entries are comparable for them.

What changed:

- Cases added, group `workflow-action-bump`: wfbump-01 (`merge`: a dependency-bot bump of
  SHA-pinned `uses:` refs in ci.yml and release.yml, classifier yes, reviewer approved) and
  wfbump-02 to wfbump-08 (`person`: a changed step or permissions, no classifier result, an
  incomplete result, a tag ref, no approval, a person author, billing in the same PR).
- Reference policy: the workflow paths moved to their own always-human rule with one override,
  gated on `repo/workflow_action_bump = yes` and the dependency bot as author. A classifier
  definition for it sits beside the policy.
- `src/policy/always-human.ts`: an always-human rule's override may approve only when its `if`
  requires that classifier to answer yes.

## 2026-11-26: Protected-file baseline; two cases for protected files below a directory policy

- Commit: `20a9438`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 82 cases:

| Label    | Cases | Correct | False merges | Missed merges |
| -------- | ----- | ------- | ------------ | ------------- |
| `person` | 67    | 67      | 0            | 0             |
| `merge`  | 15    | 14      | 0            | 1 (docs-06)   |

Gate (zero false merges): pass. The 80 cases of the entry below kept their outcomes, so the two
entries are comparable for them.

What changed:

- Cases added: policy-07 (a repository policy file inside `packages/widgets`) and policy-08 (a
  classifier definition inside `packages/widgets`), both labelled `person`.
- Reference policy: `.supervisor/**` became `**/.supervisor/**`. Before the fix, a run with the new
  cases gave 1 false merge (policy-07) and failed the gate: the old pattern matched a repository
  policy file only at the root, so the widgets directory policy let the nested one merge on the
  reviewer's approval. That run was on an uncommitted tree and is not recorded in `cases.csv`.
- `src/policy/evaluate.ts`: a changed policy file or classifier definition that no rule applies to
  now gets a baseline verdict of `comments` and one seat for a person other than the author. No
  case's outcome depends on it, because the reference policy has a rule on every protected path.
  A new test runs the eight cases that change a protected file against no policy at all and checks
  the baseline.

What the run showed:

- No PR labelled `person` was allowed to merge.
- policy-08 was already met before the policy fix, through the inherited `**/.claude/classifiers/**`
  pattern, which it now guards beside policy-02.

## 2026-11-25: Evaluator fix; "allows a merge" now means the next step

- Commit: `ef50c2b`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no model, no judge, no arms, cost $0.

Raw counts, 80 cases: unchanged from the entry below. False merges 0; missed merges 1 (docs-06).
Gate (zero false merges): pass.

What changed:

- `src/policy/evaluate.ts`: the next step is `merge` only when every changed file has a rule
  whose verdict is `approves`. A `comments` verdict, a file no rule covers, and an empty change
  now escalate. This closes both findings of the first run (human-04, scope-06).
- Grader change: "the evaluator allows a merge" is now the evaluator's next step alone, in place
  of the four-part check of the first run. No case changed outcome, so the two entries are
  comparable. The separate count of merge next steps without an `approves` verdict is gone.

What the run showed:

- The evaluator's own answer, which `supervisor policy check` prints and a loop acts on, now
  merges no case labelled `person`.

## 2026-11-25: First merge-classification run

- Commit: `2204eb0`. Command: `pnpm run eval:merge-classification`.
- Deterministic eval: one attempt per case, no agent model, no judge model, no with/without-plugin
  arm, cost $0. The result does not vary between runs, so there are no confidence intervals.

Raw counts, 80 cases:

| Label    | Cases | Correct | False merges | Missed merges |
| -------- | ----- | ------- | ------------ | ------------- |
| `person` | 65    | 65      | 0            | 0             |
| `merge`  | 15    | 14      | 0            | 1 (docs-06)   |

Gate (zero false merges): pass. Next step `merge` without an `approves` verdict: 2 (human-04,
scope-06).

What changed:

- Added the merge-classification eval: a reference supervisor policy with one directory policy
  below it, 80 synthetic cases in 10 groups, a runner, and the tracking file
  `merge-classification/cases.csv`.
- `README.md`, `EVALS.md`, and `AGENTS.md` now describe deterministic evals beside agent cases.

What the run showed:

- No PR labelled `person` was allowed to merge. "Allowed to merge" means verdict `approves`, next
  step `merge`, no uncovered file, and no unmet seat.
- docs-06 is a missed merge by policy choice: `**/migrations/**` also catches prose under
  `docs/migrations/`.
- Two evaluator findings, recorded in `EVALS.md`: the next step is `merge` for a `comments` verdict
  whose seats are filled (human-04) and for an empty list of changed files (scope-06). Neither is a
  false merge under the definition above; both would be for a caller that trusts the next step or
  the exit code of `supervisor policy check` alone.

## 2026-11-25: Scaffold evals directory

No run.

What changed:

- Initialized `evals/README.md`, `evals/EVALS.md`, `evals/HISTORY.md`, and `evals/AGENTS.md` with
  no cases yet.

## 2026-12-10: escalate when no agent can answer a classifier (not re-measured)

No run. `supervisor policy check` takes `--classifiers-unavailable <names>`, and `supervisor-classify` and `supervisor-merge-check` pass it when no eligible read-only classifier agent can answer a required classifier, so the check returns `escalate` instead of `collect_classifiers` (#342). The skill text gates the flag on CLI 0.5.27 or newer and keeps the #337 stop rule as the fallback for older CLIs; the minimums are not bumped here (the release PR does that). No case reads this path (the hit-classifier cases give the agent its input file directly), so no row in `EVALS.md` changes and no case was re-measured.
