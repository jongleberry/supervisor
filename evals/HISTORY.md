# Eval history

This log only grows, newest entry first. Scores in different entries are not comparable when a
case, grader, fixture, or model changed between them; each entry says what changed. The current
scores are in [EVALS.md](EVALS.md).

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
