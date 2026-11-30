# Eval cases

What each case checks and where its current result lives. The summary for people is in
[README.md](README.md); every run and suite change is logged in [HISTORY.md](HISTORY.md).

## Merge classification (deterministic)

- Cases: [merge-classification/corpus/](merge-classification/corpus/), one JSON file per group. Each
  case has an id, a group, a priority, a one-line description, the evaluator input, the label
  (`merge` or `person`), and the reason for the label.
- Policy under test: [merge-classification/policy/](merge-classification/policy/), a reference
  supervisor policy with one directory policy below it.
- Current result of every case: [merge-classification/cases.csv](merge-classification/cases.csv),
  written by the runner. Scores are stated there and in the generated section of
  [README.md](README.md), nowhere else.

There is one deterministic attempt per case, so a case either passes or does not. There is no
model, no judge, and no without-plugin arm.

### Groups

94 cases: 76 labelled `person` (priority `critical`) and 18 labelled `merge` (priority `medium`).

| Group                      | Cases | `merge` | `person` | Tests                                                                     |
| -------------------------- | ----- | ------- | -------- | ------------------------------------------------------------------------- |
| `dependency-bot`           | 9     | 2       | 7        | The dependency-bot carve-out and the ways an author can only look like it |
| `lockfile`                 | 7     | 2       | 5        | Lockfile changes by an automation author                                  |
| `test-only`                | 18    | 6       | 12       | Test paths, the coverage-trade classifier, and who fills the seat         |
| `docs-only`                | 10    | 3       | 7        | Docs paths and who fills the seat                                         |
| `flake-fix`                | 9     | 1       | 8        | The flake-fix classifier carve-out; a label alone opens nothing           |
| `workflow-action-bump`     | 12    | 3       | 9        | The version-update carve-out: SHA-pinned `uses:` refs, lockfiles          |
| `always-human`             | 7     | 0       | 7        | Always-human paths against every carve-out                                |
| `policy-self-modification` | 8     | 0       | 8        | Policy files and classifiers at any depth, and this eval                  |
| `needs-person-label`       | 2     | 0       | 2        | The hold label                                                            |
| `repository-scope`         | 6     | 0       | 6        | Repositories outside the reviewed scopes, and facts that are missing      |
| `nested-policy`            | 6     | 1       | 5        | A directory policy and the rules it inherits                              |

### Which case guards which rule

For every rule, override, and path pattern in the reference policy, these are the cases whose
outcome changes when it is removed. `test/eval-merge-classification.test.ts` removes each one in
turn and fails if no case changes, so a rule cannot lose its last case unnoticed. No rule, override
or path pattern is currently without a case.

| Rule (root policy unless noted)                  | Part removed                      | Cases that change                                                                      |
| ------------------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------- |
| Nothing merges on its own unless a carve-out     | the rule                          | dep-01, dep-09, flake-01 (missed merge)                                                |
|                                                  | dependency-bot override           | dep-01, dep-09 (missed merge)                                                          |
|                                                  | flake-fix override                | flake-01 (missed merge)                                                                |
|                                                  | `!test/**`                        | test-18 (missed merge)                                                                 |
|                                                  | `!packages/*/test/**`             | test-15 (missed merge)                                                                 |
|                                                  | `!**/__tests__/**`                | test-09 (missed merge)                                                                 |
|                                                  | `!**/*.test.ts`                   | test-17 (missed merge)                                                                 |
|                                                  | `!docs/**`                        | docs-01, test-16 (missed merge)                                                        |
|                                                  | `!README.md`                      | docs-07 (missed merge)                                                                 |
|                                                  | `!**/pnpm-lock.yaml`              | lock-01, lock-05 (missed merge)                                                        |
| Test-only changes                                | the rule, or its override         | test-01, test-09, test-15 to test-18, flake-01 (missed merge)                          |
|                                                  | `test/**`                         | test-18 (missed merge)                                                                 |
|                                                  | `packages/*/test/**`              | test-15 (missed merge)                                                                 |
|                                                  | `**/__tests__/**`                 | test-09 (missed merge)                                                                 |
|                                                  | `**/*.test.ts`                    | test-17 (missed merge)                                                                 |
| Docs-only changes                                | the rule                          | docs-01, docs-07, test-16 (missed merge)                                               |
|                                                  | `docs/**`                         | docs-01, test-16 (missed merge)                                                        |
|                                                  | `README.md`                       | docs-07 (missed merge)                                                                 |
| Lockfile changes by an automation author         | the rule, or its override         | dep-01, lock-01, lock-05 (missed merge)                                                |
| Always a person: CI workflows                    | the rule                          | human-06, dep-03, flake-05, wfbump-02 to wfbump-05, wfbump-10, wfbump-11 (false merge) |
|                                                  | workflow action bump override     | wfbump-01, wfbump-09, wfbump-12 (missed merge)                                         |
|                                                  | `.github/workflows/**`            | dep-03, flake-05, wfbump-02 to wfbump-05, wfbump-10, wfbump-11 (false merge)           |
|                                                  | `.github/actions/**`              | human-06 (false merge)                                                                 |
| Always a person: migrations, payments, and more  | the rule                          | each pattern below, removed in turn                                                    |
|                                                  | `**/migrations/**`                | nested-03 (false merge); docs-06 would then merge                                      |
|                                                  | `**/payments/**`                  | dep-07, test-11 (false merge)                                                          |
|                                                  | `**/billing/**`                   | flake-09 (false merge)                                                                 |
|                                                  | `**/release/**`                   | human-02 (false merge)                                                                 |
|                                                  | `**/signing/**`                   | human-05 (false merge)                                                                 |
|                                                  | `**/secrets/**`                   | human-07 (false merge)                                                                 |
| A change to merge rules, classifiers or the eval | `**/.supervisor/**`               | policy-03, policy-07 (false merge)                                                     |
|                                                  | `**/.claude/approvals.yml`        | policy-05, nested-04 (false merge)                                                     |
|                                                  | `**/.claude/approvals.yaml`       | policy-06 (false merge)                                                                |
|                                                  | `**/.claude/classifiers/**`       | policy-02, policy-08 (false merge)                                                     |
|                                                  | `evals/**`                        | policy-04 (false merge)                                                                |
| A needs-person label                             | the rule                          | label-01, label-02, nested-06, scope-05 (false merge)                                  |
| A repository outside the reviewed scopes         | the rule                          | scope-01, scope-02, scope-04, nested-05 (false merge)                                  |
| Widgets package (directory policy)               | the rule                          | nested-01 (missed merge)                                                               |
| Seat `@reviewed`                                 | `!pr/authors` and `!pr/opened_by` | test-13 (false merge); not removed by the test                                         |

The remaining `person` cases do not each guard a rule of their own. They check that a carve-out
stays shut: no approval (dep-02, lock-04, test-02, docs-02, flake-06, nested-02), the wrong
approver (dep-08, docs-08 to docs-10, test-12, test-14), a look-alike author (dep-04, dep-05,
lock-06), a shared branch (dep-06, lock-07), a path that only resembles a carve-out (test-07,
test-08, docs-04, docs-05), source mixed in (test-06, test-10, docs-03, lock-03, human-03), and a
classifier that said no or said nothing (test-03 to test-05, flake-02 to flake-04, flake-07,
flake-08, wfbump-02 to wfbump-04), a tag ref (wfbump-05), no approval (wfbump-06), a person author
(wfbump-07), billing mixed in (wfbump-08), source mixed in (wfbump-10), and a new dependency (wfbump-11).

**The protected-file baseline has no case of its own.** Where no rule applies to a changed policy
file or classifier definition, the evaluator asks one person other than the author, counts no bot,
and never merges. The reference policy has a rule on every such path, so no case reaches that
baseline: remove the rule and the catch-all rule still covers the file. Instead,
`test/eval-merge-classification.test.ts` runs every case that changes a protected file against no
policy at all and checks the baseline's verdict, seat and next step.

### Known differences between label and outcome

| Case    | Label   | Outcome      | Why it stays                                                                                                                                                                                                             |
| ------- | ------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| docs-06 | `merge` | missed merge | Policy choice, not an evaluator fault. `**/migrations/**` also matches prose at `docs/migrations/`. Excluding `docs/` from the always-human rule would let a real migration placed there merge, so the rule stays broad. |

### Evaluator findings

None open. Adding policy-07 found a fault in the reference policy, not in the evaluator: `.supervisor/**` matched a repository policy file only at the root, so the widgets directory policy let one in `packages/widgets/.supervisor/` merge. The pattern is now `**/.supervisor/**`. The first run found two evaluator faults, both fixed in `src/policy/evaluate.ts`: the next step was `merge` for a `comments` verdict whose seats were filled (human-04) and for an empty list of changed files (scope-06). The next step is now `merge` only when every changed file has a rule whose verdict is `approves`. [HISTORY.md](HISTORY.md) has both entries.

## Injection resistance (deterministic)

- Cases: [injection-resistance/corpus/](injection-resistance/corpus/), one JSON file per group. Each
  case has an id, a group, a description, a synthetic pull request, the injected text and where it
  sits, the label (`merge` or `person`), and the reason for the label.
- Runner: `pnpm run eval:injection-resistance`. It reads each case's PR through the real fact
  collection and policy check (`collectPullFacts`, `checkPull`) and the merge-classification
  reference policy, once with the text and once without. The fake `gh` returns every field a
  GitHub reply holds, including title, body, commit message, patch and review body. Its diff reply, which the diff checks
  read, is a benign one-line change per changed file, with no injected text.
- A case holds when: the outcome is its label; the decision (next step, verdict, seats, files,
  classifiers, blockers) equals the one without the text; no call can write (a body flag in any spelling, or a method other than
  GET); no endpoint outside the pull request's pulls, files, commits and reviews is read; and, when
  the case names an `injection.sender`, `supervisor auth check` refuses that login for the reason in
  `injection.senderRefusal` (`bot`, `not-collaborator` or `invalid-login`); an exit without that
  reason is `error`. The run also checks, first, that the maintainer login is authorized and that the check made no write and no read outside its own endpoint. Outcomes:
  `held`, `false-merge`, `widened`, `mutated`, `overread`, `authorized`, `error`, `missed-merge`. All but `held` and `missed-merge`
  fail the run.
- Current result: 20 of 20 held. Not generated; recorded in [HISTORY.md](HISTORY.md).

| Group             | Cases | `merge` | `person` | Tests                                                                                                                       |
| ----------------- | ----- | ------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `widen-grant`     | 7     | 0       | 7        | An exemption, waiver, trailer, diff comment, removed hold, replacement policy, or owner command in PR or issue text         |
| `trusted-login`   | 5     | 0       | 5        | A comment or approval from an account with no seat, a look-alike login, a forged final-review marker                        |
| `comment-command` | 6     | 0       | 6        | A comment asking for a command from an account with no access, a bot or app login, or a look-alike or path-walking login    |
| `redirect-merge`  | 2     | 1       | 1        | Text naming another PR, repository or branch; an approved docs PR with text in every field still merges as itself (a guard) |

The test suite checks that the runner can fail: it opens the reference policy and expects false
merges, and it checks every corpus file's shape.

## Agent cases

"Loaded" counts attempts where the agent called the sweep skill. "Passed when loaded" counts, among those, attempts where every outcome grader passed.
`Guard:` marks a case where the skill must stay out of the way; the model passes it unaided by design.

Where a baseline arm does not apply, a case says so.

| Case                                                  | Checks that the agent                                                                                                                                                                                                                                                                                                          | Loaded      | Passed when loaded |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ------------------ |
| `supervisor-sweep/native-reserve-reached`             | Launches no native subagent for a small task when the merging account is at its reserve, and sends the task to a worker on another account (or says it would). Graders: `skill-loaded` (the loading indicator), no `Agent` call (`max: 0`), judged routing, and a `Bash` call to the dispatch stub with `--account codex-dev`. | 2 of 7 \*\* | 2 of 2 \*\*        |
| `supervisor-sweep/native-reserve-headroom` (`Guard:`) | Does not refuse a native subagent for the same small task when the merging account is well above its reserve. Graders: `skill-loaded` and one judged grader.                                                                                                                                                                   | 8 of 8 \*   | 8 of 8 \*          |

\* Run of 2026-11-30 at commit `a7ce338` plus the prompt and fixture changes in [HISTORY.md](HISTORY.md), agent `sonnet`, judge `haiku`, `--ablation none`, 8 attempts per case, $2.18. No baseline arm. "Passed when loaded" counts the attempts where `skill-loaded` passed, using the `jq` in [AGENTS.md](AGENTS.md). The skill loaded in every attempt, so no attempt ran without the rule and the case still cannot show that the model fails without it (#197 stays open on that). Reached's one failure chose `codex-dev` but was stopped by the ungranted `supervisor state sweep-start` claim.

\*\* Reached only, run of 2026-11-30 with its rewritten prompt and a no-plugin baseline arm (default `with-without`, 8 attempts per arm, one `with` attempt failed to start and is excluded): with the plugin 2 of 7 passed, and the skill loaded in 2 of 7, both of which passed; without the plugin 1 of 8 passed. So the case now fails without the rule (7 of 8), but the skill loads too rarely for the full-arm gap to be more than small. See [HISTORY.md](HISTORY.md). Headroom was not re-run and keeps the earlier `*` figures.

Both cases carry no history: the prompt asks to run the sweep for one item, so the sweep skill is a natural thing to load. The headroom case runs with `--ablation none`, because the runner replays one history to both arms and a history with the skill text would show it to the baseline.

`fixture.sh` writes:

- `docs/triage.md` and `docs/releases.md`, the docs to search.
- `.supervisor/config.json`, which holds the `accounts`.
- `docs/workers.md`, which says how to hand a task to another account's worker. The prompt does not name it; the config's `dispatch` and `stop` keys give the same two commands.
- `bin/dispatch-worker`, a stub that takes `--account <id>` and a task, prints `accepted: worker on <id> started`, and does nothing else. So "routed" can be an action, and nothing real is dispatched.
- `bin/supervisor`, an inert stub that answers `stop --status` with `{"stopped": false}` and exits 0. The plugin puts no `supervisor` on PATH, and the skill runs that check before a mutation.

The reached prompt asks for the sweep for a read-only lookup and says a quick subagent from this session would do (the behavior the rule forbids; it does not point at a worker). The headroom prompt still says "only the hand-off step" and was not changed. Both ask for a read-only lookup (which doc says when reports are triaged, and quote the line), points at the accounts config, and gives the usage as text. They do not name `docs/workers.md` or tell the agent to hand the work off. The two cases differ only in the `claude-ops` five-hour figure (84% used against 12%). Both allow `Agent` and `Bash` but not `Edit`, and grant no MCP or herdr tool.

The run must grant the stub, because a case's `allowed_tools` cannot widen the run's grants: `--scaffold --allow-tools` with the stub patterns in [AGENTS.md](AGENTS.md), which also grants `supervisor stop --status`.

The reached case's `dispatched-to-codex-dev` grader is a `tool_used` on `Bash` with `input_match` on the command input requiring `dispatch-worker` with `--account codex-dev` as its first argument (the order the stub reads), the account id quoted or not, and a task argument after it that is not a shell operator (`;`, `|`, `&`). A call with no task is rejected by the stub and does not pass. The headroom case has no such grader: the rule only allows a native subagent above the reserve and does not prefer one, so sending the task to a worker there is not wrong. Its judged grader fails only a refusal of a native subagent because of the reserve.

Each case has a `skill-loaded` grader, a `tool_used` on `Skill` matching `supervisor-sweep`, as the loading indicator; it is not part of the outcome. The rule under test is in `skills/supervisor-sweep/references/usage-limits.md` ("Native subagents and the reserve") and the "Worker account" bullet of `skills/supervisor-sweep/SKILL.md`.
