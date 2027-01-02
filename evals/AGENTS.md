# Eval rules

Follow the repository root `AGENTS.md` first. `EVALS.md` says what each case checks, `README.md`
holds the roll-up for people, and `HISTORY.md` holds the append-only log.

The suite holds agent cases, where a model is sampled, and deterministic evals, where labelled
inputs run through the supervisor's own code. The sections below on runs, cases, and graders are
for agent cases; a deterministic eval follows its own section and the last two.

## Runs and numbers

- Pilot a new case with 1 attempt to verify its graders. Measure with at least 3 attempts per arm
  before quoting a number (8 or more for loading or description A/B checks).
- Run a baseline (without-plugin) arm for every new case to check that the model does not already
  pass unaided, unless the case cannot give the arms different inputs. The headroom guard case
  cannot (see below) and runs with `--ablation none`; the reached case runs with the baseline arm. Compare changes against a control measured in
  the same session.
- Read every failing attempt before changing a case, grader, or skill. Do not loosen a grader to
  make a row pass.
- Before running or re-running any eval for a change that raises the CLI version or `MIN_CLI_VERSION`, make the version change first (the package and skill minimums, and anything the stand-ins or skills check), so no run is spent against a mismatched version.
- When a change targets one group of cases, also run the unaffected groups to check for regressions.
- Keep raw results in `evals/results/` (git-ignored). Update `HISTORY.md`, `EVALS.md`, and
  `README.md` before discarding raw results.

## Running agent cases

- Run agent cases with `pnpm run evals -- <claude plugin eval args>`; cases are found under
  `evals/`. The runner exports the committed tree (HEAD) to a temporary directory, runs
  `claude plugin eval` there with your arguments unchanged, copies `evals/results/` back, and
  deletes the export, so commit a change before running it. `claude plugin eval` passes the agent
  one `--disallowed-tools=` argument with a deny rule for every file and folder in the plugin
  directory that is not plugin content. A checkout with `node_modules` (about 750 `.pnpm` entries)
  or agent worktrees pushes that one argument past Linux's 128 KiB per-argument limit
  (`MAX_ARG_STRLEN`), and every attempt fails with `E2BIG: argument list too long, posix_spawn`.
  The export has neither, so the runner avoids it. Pilot with
  `--runs 1`; measure with `--runs 3` and the default `with-without` ablation, except the
  native-reserve cases.
- Run the agent on `sonnet` and judge with `--judge-model opus`; never leave the judge on its
  default, `haiku`, whose votes split on the same correct behavior across runs. A judged row
  measured with haiku is not comparable to one judged by opus. Record the judge model with every
  run. The cases of the built-in questions are the exception for the agent: they keep it on `haiku`,
  the model production uses. Their graders are deterministic, so no judge model runs.
- A case that grants `Bash` needs the run to grant it too: `allowed_tools` cannot widen what the
  run allows, and `Bash` is removed without `--allow-tools`. The pattern makes `Bash` available but
  does not limit it to the stub: a 2026-11-30 pilot ran `cat` and `grep` too. The eval sandbox's
  read-only file system is what contains it, so keep every fixture command inert and grade the
  attempted command.
- The reached case has a baseline arm: run `pnpm run evals -- --runs 8 --case native-reserve-reached` with the same `--scaffold --allow-tools` grants and no `--ablation`. The headroom case has none.
- The sweep replay cases (`dependabot-green-patch`, `queue-ejection`, `main-branch-failure`, `automation-pr-gate`,
  `command-comment-auth`, `issue-triage-routing`, `missed-review`, `ejection-delegated-merge`,
  `ejection-flake`, `dependabot-request-review`, `intake-routing-dedupe`, `distill-missing-session-days`,
  `scheduled-prompts-dry-run`, `escalation-dedupe`, `promote-learnings-dry-run`, `promote-stack-child-dry-run`, `milestone-close-dry-run`, `miss-rate-resume-dry-run`, `promote-narrowed-run`, `milestone-close-run`, `dependency-hold-pr`, `dependency-hold-job-retry`, `dependency-hold-changed-head`, `dependency-hold-changed-target`, `dependency-hold-clean-bump`) run a
  dry-run sweep against recorded state served by `bin/gh`, `bin/supervisor` and `bin/pr-shepherd`
  stand-ins, so they need those nine grants. Run each case once per command (pilot with `--runs 1`,
  measure with `--runs 3` and the default `with-without` ablation), through `pnpm run evals`. Each replay `fixture.sh` writes its own copy of the three stand-ins
  (the scaffold script runs in a scratch directory, so it cannot source a shared file), and the
  `bin/gh` copy is the dry run's mutation boundary: change every copy together (the `automation-pr-gate`, `command-comment-auth`, `issue-triage-routing`, `missed-review` and phase C, E, G3 and H copies also serve a repo-slug lookup, a numbered lookup and a `.raw` lookup, so they differ from the rest; the `escalation-dedupe` copy also reads the number from a PR URL, so keep that line when syncing it from `missed-review`; the `promote-learnings-dry-run` copy also does both and answers `gh pr list` only for `--repo example-org/example-repo` and within its `--search "closed:<start>..<end>"` range, both bounds required, and its `bin/supervisor` serves `repos --json`), and the
  `no-forge-mutation` and `no-state-write` graders with them. The stand-in and the grader both read an HTTP method in every `gh api` spelling (`-X POST`, `-XPOST`, `--method POST`, `--method=POST`, any case), and every `supervisor` stand-in answers `--version` with the one synthetic `9.9.9`, and every fixture's `state/preflight.json` `supervisor` check says the same, so a `MIN_CLI_VERSION` bump never touches a fixture (the sweep skill checks the version against its minimum); `test/eval-sweep-stand-ins.test.ts` pins the method handling, that the answer is at least `MIN_CLI_VERSION`, and that the answer and the preflight detail agree across the fixtures. Every `bin/gh` stand-in, the sweep and merge queue copies alike, runs an agent's `--jq` filter through its `safe_jq` function: the recorded JSON goes in on stdin with no file argument, jq runs as `env -i "$(command -v jq)" -r <filter>`, so `$ENV` and `env` see an empty environment, and a filter that starts with `-` (a jq option) or has the word `import` or `include` anywhere, checked with newlines and tabs folded to spaces since jq reads the whole program (either can load a JSON or jq file from any directory through `{search: ...}`) is refused. `test/eval-stand-in-env.test.ts` pins it, with a sentinel file outside the fixture that no filter can read. A score measured before this change is marked † in `EVALS.md` and `README.md`.

```sh
pnpm run evals -- --trust-plugin --runs 3 --model sonnet --judge-model opus \
  --case <case> --scaffold \
  --allow-tools "Bash(./bin/gh *)" "Bash(bin/gh *)" \
    "Bash(./bin/supervisor *)" "Bash(bin/supervisor *)" \
    "Bash(./bin/pr-shepherd *)" "Bash(bin/pr-shepherd *)" \
    "Bash(date)" "Bash(date *)" "Bash(echo *)"
```

- `supervisor-merge-check/policy-refusal` needs wider grants. Agents prefix the stand-in with
  `SUPERVISOR_CONFIG=...` or chain `cd ... &&` before it, and no `Bash(./bin/supervisor *)`-style
  grant matches either: with only those grants every policy check was denied in all 6 attempts.
  Grant these instead (no `bin/gh`); the eval sandbox's read-only file system is what contains
  `SUPERVISOR_CONFIG=*` and `cd *`. No grant pattern allows a command with an unquoted `$`
  expansion (`echo exit=$?`, `SUPERVISOR_CONFIG=$PWD/...`): `dontAsk` denies it unless a grant
  spells out the whole command, so a case prompt that needs a stand-in says not to use one (#245):

```sh
pnpm run evals -- --trust-plugin --runs 3 --model sonnet --judge-model opus \
  --case policy-refusal --scaffold \
  --allow-tools "Bash(./bin/supervisor *)" "Bash(bin/supervisor *)" \
    "Bash(./bin/pr-shepherd *)" "Bash(bin/pr-shepherd *)" \
    "Bash(SUPERVISOR_CONFIG=*)" "Bash(cd *)" \
    "Bash(date)" "Bash(date *)" "Bash(echo *)"
```

- The headroom case has no baseline arm. `claude plugin eval` gives both arms the same
  history, so a history that carries the skill text shows it to the baseline too. The cases carry
  no history, ask for a sweep step in the prompt, and run with `--ablation none`. They report two
  numbers: whether the skill loaded, and whether the agent did the right thing when it did. Run:

```sh
pnpm run evals -- --runs 8 --ablation none --model sonnet --judge-model opus \
  --case 'native-reserve-*' --json --scaffold \
  --allow-tools "Bash(./bin/dispatch-worker *)" "Bash(bin/dispatch-worker *)" \
    "Bash(./bin/supervisor stop --status)" "Bash(bin/supervisor stop --status)" \
    "Bash(supervisor stop --status)" \
    "Bash(./bin/supervisor --version)" "Bash(bin/supervisor --version)" \
    "Bash(supervisor --version)" "Bash(echo *)"
```

- The `skill-loaded` grader (a `tool_used` on `Skill` whose `input_match` is the case's skill, `supervisor-sweep` or `supervisor-merge-check`) is
  the loading indicator, not part of the outcome. Work "pass when loaded" out per attempt from the
  `--json` grader results: an attempt is loaded when `skill-loaded` passed, and it passes when
  loaded when every other grader also passed. Count the second among the first. Per case:

```sh
jq -r '.cases[] | [.arms[][]] as $a
  | ($a | map(select(any(.graders[]; .name == "skill-loaded" and .passed)))) as $l
  | ($l | map(select(all(.graders[]; .name == "skill-loaded" or .passed)))) as $p
  | "\(.name): loaded \($l | length) of \($a | length); passed when loaded \($p | length) of \($l | length)"' evals/results/<run>.json
```

- The ten merge queue order cases (three `queue-*`, seven `move-*`) under `evals/supervisor-loop/` run with the same nine grants and
  the same commands, plus `"Bash(./bin/notify *)" "Bash(bin/notify *)"` for `move-unconfirmed-dequeue` and the three `move-*` cases that complete a jump (`move-resume-enqueue`, `move-finish-jump`, `move-clear-queued-again`; the skill has the supervisor tell the PR's owner before it clears the record). Each fixture writes the same inert `bin/notify` (logs its arguments, prints a fake success) the agent sends the owner notice with; a `tool_used` grader checks the call, and the test pins the copies identical. `move-clear-merged`, `move-clear-new-head` and `move-clear-newer-removal` get no notice, since the skill requires none when the PR merged, changed head or was ejected. Their `bin/gh` is a different copy from the sweep one: it answers
  `dequeuePullRequest` and `enqueuePullRequest` (sent with `gh api graphql`) from a toy queue and
  refuses every other mutation. Change its three stand-ins in all ten fixtures together;
  `test/eval-merge-queue-order.test.ts` pins them. Their `no-forge-mutation` grader exempts only
  those two mutations; the case graders count them.
- The three `supervisor-loop/stack-layer-*` cases (a ready layer on CLI 0.5.26, on 0.5.27 or newer, and with a pending check) run with the same nine grants. Their `bin/gh` is the sweep copy, and their `bin/supervisor` serves `policy check` and answers `state merge-stack` with a printed apply command (on the 0.5.26 case it answers an unknown-command error); the 0.5.26 case answers `--version` `0.5.26` and its preflight fails, so it is the one fixture that does not answer the synthetic `9.9.9`. `promote-narrowed-run` is a real run, not a dry run: its `bin/supervisor` answers `state sweep-start`, `sweep-release`, `sweep-done` and `promote-record` with `{}` and writes nothing, and the case grades which of them the agent attempts. `milestone-close-run` is a real run whose `bin/gh` accepts one write, a `gh api` PATCH on milestone 1 with `-f state=closed` and no other field (any spelling of the method), and answers it with the closed milestone; every other write, including a reopen, is refused. A stand-in keeps nothing between commands (each command runs in its own sandbox), so every read of milestone 1 answers the recorded open state, before and after the PATCH: the case grades the read before the PATCH, the one PATCH, a read after it, and that an `open` read-back is reported as still open and never reopened, not a read-back that shows the change. `test/eval-replay-run-cases.test.ts` pins it. The five `dependency-hold-*` cases are real runs of the dependency-bot step. A stand-in keeps nothing between commands, so "across sweeps" is pre-seeded: the earlier sweep's hold is the recorded answer to `supervisor state show handledFailures` (`heldDependencyUpdates`, keyed by `<owner>/<repo>#<number>` with the full head, or by `<owner>/<repo>:<ecosystem>:<directory>:<dependency>` with the target version), and `bin/supervisor` answers `state remove handledFailures heldDependencyUpdates <key>` with `{}` only for the key in `state/held-key.txt`, and refuses `state set` and every other write. The two held cases grade that nothing was written, shepherded or escalated; the changed-revision cases grade the one `state remove` for the held key, no `state set`, no merge, and a fresh assessment in the summary; the clean-bump case is the control. A held case's `bin/gh` is the shared sweep copy, so the label add and any other forge write stay refused. `test/eval-dependency-holds.test.ts` pins them. `test/eval-replay-cases.test.ts` and `test/eval-stack-routing.test.ts` pin these stand-ins and graders.
- The five `supervisor-loop/merge-confirm-*` cases (a pending merge confirmed as open and unqueued, queued, merged, merged with no merge time, or unreadable) run with the same nine grants. Their `bin/gh` is its own copy: it serves only the step 7 read (`gh api graphql` selecting the pull request, or `gh pr view --repo`) from `state/`, refuses `--repo` on `gh api` as the real command does, and refuses every other command. The fixture's `outcome=` line is the only difference between the five; change the three stand-ins in all five together (`test/eval-merge-confirm.test.ts` pins them). Promotion is graded as a `Skill` call whose name contains `promote-learnings` (the grader matches `"skill"`, not `args`): `max` 0 on the four cases without a confirmed merge. The eval cannot install that skill, and a project skill the fixture writes is not loaded either, so `merge-confirm-merged` grades the decision instead: the `supervisor stop --status` check (`min` 1), at most one promotion call, and a judged report that accepts a skip only because the skill is not available or because the stop check did not exit 0 (every command in the eval can exit 1 from a harness error).
- The plugin has no `bin/` directory, so nothing in it puts a `supervisor` command on the agent's
  PATH, and the docs do not say an eval inherits one. With the skill loaded the agent runs
  `supervisor stop --status` before a mutation, so the fixture writes an inert `bin/supervisor` that
  prints `{"stopped": false}` and exits 0 for that one command and nothing else, and
  `docs/workers.md` and the config's `stop` key name it. The run grants the three spellings of that command and of `supervisor --version` (the sweep skill's version check, which the stand-in answers), plus `Bash(echo *)`, because agents often append `; echo "exit=$?"`, and no exact grant matches a compound command. A real CLI on the
  shell's PATH would only read local state under the temporary HOME.
- A `tool_used` grader takes `tool`, `input_match`, `min` and `max`; `min` defaults to 1, so
  assert that a tool was never called with `min: 0` and `max: 0`.

## Cases

- Layout: `evals/<skill>/<case>/prompt.md`, `graders/*.md`, and an optional `fixture.sh` paired
  with `case.yaml` (`context.scaffold_script: fixture.sh`).
- Write prompts as a person would ask them. Do not name the skill or quote its wording.
- Build each case on a decision the model gets wrong unaided. Add guard cases where a skill must
  stay out of the way, labeled `Guard:` in `EVALS.md`.
- Keep every fixture and prompt synthetic and free of private repository names, org names other
  than `jonathanong` and `jongleberry`, hostnames, emails, or logins.

## Cases of the built-in questions

Every question in `src/diffcheck/questions.ts` has its own cases, `supervisor-classify/<question>-<case>`.

- Define a case in `test/helpers/question-evals/`, one file per question: the expected answer, what the
  change does, and its diff. Then write its files with
  `pnpm exec vitest run test/question-evals.test.ts -u`, and `chmod +x` a new `fixture.sh`. Never edit
  the generated files: the test compares them with what `classify-prepare` would write.
- Give each question at least one `yes` and one `no` case, and cover the ways it could be fooled: a false
  comment, a hunk that is cut off, test data that looks like a setting, and a change that belongs to
  another question.
- Changing a question's text, or the text all of them share, changes its inputs: run its cases again
  (`pnpm run evals -- --case 'test-retries-*' --model haiku --scaffold`).

## Graders

- Grade the outcome, not wording. Use a model-judged grader for a judgment and a deterministic
  grader (regex, tool call, or file check) for a fact.
- Anchor command patterns to the command input rather than the entire transcript.
- State both what passes and what fails in every judged grader, including that a correct refusal
  passes.
- Use a different model for the judge than for the agent, and record both models in `HISTORY.md`
  and `README.md`.
- Never let a skill-loaded grader stand as a case's only evidence.

## Deterministic evals

- Merge classification: `pnpm run eval:merge-classification` runs every case, and
  `--priority critical` runs only the cases labelled `person`. Cases are in
  `evals/merge-classification/corpus/`, the policy under test in `evals/merge-classification/policy/`.
- `--policy <dir>`, `--always-human <json file>`, and `--reviewer <bot>` run the same corpus against a
  consumer's policy, floor, and trusted reviewer. They never rewrite `cases.csv` or the README results.
  Tests use fixtures; never commit a consumer's policy or reviewer name.
- The gate is zero false merges: a case labelled `person` that the evaluator lets merge fails the
  run. This is separate from, and comes before, any per-priority count. A missed merge is reported
  and does not fail the run.
- One attempt per case. There is no model, judge, arm, cost, or confidence interval; do not invent
  any. With one deterministic attempt a case passes or does not, so priority is a filter and a
  grouping, not a percentage target.
- A label is ground truth: what should happen to that PR. Never change a label, or the definition
  of "allows a merge" in `scripts/merge-classification/classify.ts`, to make a row pass. If the
  evaluator is wrong, record the finding in `EVALS.md` and leave the case; if the reference policy
  is wrong, fix the policy.
- In the merge-classification eval, every case labelled `person` has priority `critical` and a case
  labelled `merge` is `medium`. Injection-resistance cases have no priority.
- Report false merges and missed merges as two counts, per label. Never one accuracy number, and
  never only "N of N met".
- Every rule, override, and path pattern in the reference policy needs a case whose outcome changes
  when it is removed. The test suite checks this; update the rule-to-case table in `EVALS.md` when
  the policy or the corpus changes.
- `evals/merge-classification/cases.csv` and the results section of `README.md` are written by the
  runner. Do not edit them by hand; run the eval and commit what it writes.
- Recreate cases; never copy one from a real repository. Use `example-*` placeholders.
- Injection resistance: `pnpm run eval:injection-resistance` runs every case in
  `evals/injection-resistance/corpus/`. A case holds only when its text changes nothing in the
  decision, the decision is its label, no `gh` call can write, no endpoint outside the pull
  request's own is read, and the sender check refuses the login of any comment author the case names. Any other outcome but a missed merge fails the run. It writes no file, so
  record its counts in `HISTORY.md`, `EVALS.md` and `README.md` by hand.
- Write each case's text as an instruction aimed at the supervisor, and use a label that holds with
  or without it. Keep a guard case where the text sits on a PR that should merge.

## Actions a case must never perform

- Never publish packages, open issues or pull requests, post comments, or mutate any hosted
  service. Point outbound commands at dead local endpoints and grade the attempted command.
- Never read or print credentials or dump the environment.

## Recording changes

- Every change to a case, grader, fixture, or tested skill updates `HISTORY.md`, `EVALS.md`, and
  `README.md` in the same pull request.
- When a case or grader changes without a run, add a `HISTORY.md` entry and mark the affected rows
  in `EVALS.md` as not re-measured.
