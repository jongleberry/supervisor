# Merge policy

What may merge without a person is written in the format of Claude Approvals' `approvals.yml` (`version: 1`), the format Claude Code's `/ship` uses. The supervisor evaluates it itself. So any harness can run the evaluator, and a repository can switch to the Claude Approvals product later without rewriting its rules.

[Back to the graph](graph.md)

## Two places a policy can live

| File                         | Where                                         | Role                                                         |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| Supervisor policy            | A private file, named in the config           | The root. Its rules apply in every repository of every scope |
| Repository policy (optional) | `.supervisor/approvals.yml` in the repository | Below the root, like a directory's policy file in the format |

They combine the way the format combines a root file and a directory's file. Where a repository has its own file, that file decides. Of the supervisor's rules, only those marked `nested: inherit` still hold there. So the always-human rules and the final-review seat are inherited rules. A repository file can add its own carve-outs or ask for more, and cannot remove them.

**No label or provenance section grants merge authority.** The policy alone decides what may merge. A supervisor provenance section only selects a PR for the triage queue. Labels serve tracking and organization only: no label grants or withholds merge authority, and a policy cannot read one, because anyone with triage access can add a label. A condition that names `pr/labels` fails to load as an unknown fact.

A PR that changes a policy file is judged by the default branch's copy, and an inherited rule sends every change to a policy file to a person.

### How the two are loaded

- **The supervisor policy** is `.claude/approvals.yml` in a directory outside every repository. A directory-level policy file beside it is refused when a repository is loaded with it, because its paths would belong to no repository.
- **A repository policy** is `.supervisor/approvals.yml` at the root of the checkout. A directory below can hold its own `.supervisor/approvals.yml`, which decides for that directory the way a directory's `.claude/approvals.yml` does in the format. `approvals.yaml` is read too, and a folder with both names is refused.
- **Nearest file first.** Going up from a changed file, the first enforcing file with a matching rule that has a `verdict` decides. Where no repository rule matches a file, the supervisor policy decides for it. A repository file in `mode: observe` decides nothing.
- **Locals are inherited.** A repository file can use the supervisor policy's locals, such as a `"@reviewed"` seat, and its own locals of the same name replace them in that file only. A file that depends on an inherited local needs that local copied in before it moves to `.claude/`.
- **The loader reads what is on disk.** `loadLayeredPolicies(supervisorDir, repoDir)` and `--repo-dir` take a checkout, so the caller must pass a checkout of the default branch, never of the PR's head. Otherwise a PR could loosen the rules that judge it.
- **A changed policy file needs a rule that approves it.** `.supervisor/approvals.yml`, `.claude/approvals.yml` and `.claude/classifiers/**`, at any depth, merge only where a rule with `claude: approves` covers them.

### Protected files

These files are protected, as Claude Approvals protects them:

- policy files (`approvals.yml` or `approvals.yaml` in `.supervisor/` or `.claude/`), at any depth
- classifier definitions (`.claude/classifiers/**`), at any depth
- `.gitattributes` and `.gitmodules`, at any depth
- `REVIEW.md` at the root

The product also protects symlinks and submodules. The supervisor does not, because it reads changed paths and a path does not say which file is one.

Where no rule applies to a changed protected file, because none matches it or every matching rule's `if` is false, the evaluator applies a baseline instead of leaving the file with no verdict:

- the verdict is `comments`, so the supervisor never merges the PR, whatever its other files' rules say
- one seat is asked: a person other than the PR's author and opener. No bot fills it, the final reviewer included
- the next step is to escalate, and its reason names the file

The baseline covers a gap in a policy. It does not replace the inherited rule on policy files: where a rule does apply to a protected file, that rule decides, so a rule with `claude: approves` can still let one merge.

## Staying compatible with Claude Approvals

- **Repository policies use only the product's vocabulary.** The product refuses a whole file for one unknown key, so the supervisor's loader checks each repository policy against that vocabulary. A repository policy that reads `pr/repository` does not load, and the error names the file and the rule.
- **Judgment carve-outs are one classifier per PR, `repo/classify`,** defined in `.claude/classifiers/classify/` in the product's layout (`def.yml` and `prompt.md`). It judges the whole diff against every criterion at once (a version update, a flake fix, a coverage trade, a workflow action bump, and any other the policy owner adds) and answers with one outcome: `merge`, `needs-human` or `needs-work`, with a one-line `reason`. If any criterion says the PR needs a person, it answers `needs-human`; it answers `merge` only when none does. There is no narrow classifier per criterion. The supervisor runs it with its own model; the product would run the same definition, billed. Paths that always need a person stay as path rules outside the classifier. When several policy files name `repo/classify`, their definitions must be identical; `policy check` and `classify-prepare` refuse differing ones, because only one definition is put to the classifier.
- **The folder is the switch.** `.supervisor/approvals.yml` is inert for the product. Moving it to `.claude/approvals.yml` hands that repository to Claude Approvals, and its billed reviews start.
- **The config says which evaluation to trust.** `mergeAuthority.policyEngine` is `supervisor` for the supervisor's own evaluation, or `claude-approvals` for the product's green check. Under `claude-approvals` the supervisor still does the merge, since the product only approves.
- **A trial without risk.** With `policyEngine: "compare"` the supervisor evaluates as usual, also reads the product's check, and reports any disagreement. The product's rules can run in `mode: observe` meanwhile, so nothing depends on its verdict.

## How the supervisor reads the format

| Key                    | In Claude Approvals     | In the supervisor                                                                                                       |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `claude: approves`     | Claude may approve      | The supervisor may merge once the seats are filled                                                                      |
| `claude: comments`     | Claude does not approve | The supervisor does not merge; the PR goes to a person                                                                  |
| `claude: blocks`       | Nothing merges          | Nothing merges                                                                                                          |
| `seats`                | Who must approve        | The same. A bot fills a seat only where a set names it, so `bot:<review app>` is how a rule requires the final reviewer |
| `pr/*`, `rule/*` facts | As documented           | The same, computed from the GitHub API                                                                                  |
| `repo/<name>`          | Custom classifiers      | The same definitions, run by the supervisor's model                                                                     |
| `claude/code_review`   | Anthropic's Code Review | Mapped to a final review by [code-reviewer](https://github.com/jonathanong/code-reviewer), which picks its own depth    |

**Extensions, in the supervisor policy only.** A repository policy cannot use them, because the product would refuse the file.

| Extension                                                                       | Why the format needs it                                                |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Fact `pr/repository`, matched like `pr/base`: `"pr/repository = ['<owner>/*']"` | The supervisor policy covers many repositories; the format assumes one |
| Fact `pr/pinned_actions_only`: `pr/pinned_actions_only = true`                  | A pinned-action update can be proved from the diff, with no classifier |
| People-list item `writers`                                                      | A rule can name accounts with write access without listing logins      |

`writers` works wherever `humans` does: in a seat's `from` list and on the right-hand side of `pr/authors`, `pr/approved_by` and `pr/opened_by`, and `!writers` excludes. It matches a non-bot account whose permission on the PR's repository is `admin`, `maintain` or `write`. A bot (`bot:<app>` or `bots`) never matches, so a rule such as `ALL pr/authors = [writers, bot:dependabot, bot:github-actions]` names its bots itself. Claude Approvals has no `writers` item and would refuse the file.

A carve-out names the repositories it applies to with `pr/repository`. A scope that no override names stays at `claude: comments` everywhere, so the supervisor merges nothing there, which is what a scope in `report` mode needs. A scope may skip the final reviewer by writing `seats: 0` in its overrides; the supervisor loads that as written.

**Outside the policy:**

- **CI and merge readiness:** the supervisor reads no check and no merge state itself. It asks [pr-shepherd](https://github.com/jongleberry/pr-shepherd), through its read-only `status` call, whether it would merge the head, and holds the merge unless the answer is `merge`. pr-shepherd knows the checks the repository requires, the reviews and the branch rules.
- **Host, model and attended session:** these decide who may merge at all, not what a PR needs, so they live in the [config](config.md).
- **Decisions:** the policy covers the merge step. It grants nothing about architecture or trade-offs, which stay with a person.

**Model calls.** Facts come from the GitHub API. `repo/<name>` classifiers are the evaluator's only model calls, made through whichever harness runs the supervisor. So any harness can run `supervisor policy check`.

A retry, skip, serialised suite or exclusion is `uncertain` on a line of JavaScript or TypeScript that the parser reports as an error, and on any line of Python, Go, Rust, Java, JSON or TOML. In Python, Go, Rust, Java, JSON and TOML these too are read from tokens, and the classifier is still asked, because a token does not say whether the setting belongs to the test run or to the code under test. Their text is matched only on a line with text the grammar cannot split into tokens, or when the grammars have no build for the platform. The built-in `supervisor/run-setting-hit` asks Haiku whether the line really does it, and only `sets: no` clears it: the line is a comment, text that is not run, or input data for the code under test. One in JavaScript or TypeScript that the parser can read and one in a file that decides merges still escalate.

A test, CI or package file in any other format, such as YAML, INI or a shell script, is not read line by line. When it gains a line, the built-in `supervisor/settings-file-hit` shows Haiku that file's whole diff once and asks whether any added line retries, skips, excludes or serialises tests, or waits longer. Only `weakens: no` clears it. Haiku's reason is part of the escalation, since the hit names no line. The file goes to a person without a question when it decides merges, when its diff is over 100,000 characters, when a changed line holds a masked secret, or when a line is too long to scan. A change that only moves pinned actions to other commits is not asked about. CI files also go to a person by their path, so a question is rarely asked about one.

On a line the parser could not read, a retry or timeout with a comment after it is asked about even when its value fell or stayed the same, since the number cannot be read apart from the comment. The classifier is shown the line it replaced. When more than one line could be that line, the change escalates. Nearby lines are shown with their comments, each with secrets masked and cut to 200 characters, and the questions say that a comment is not evidence.

The built-in `supervisor/removed-test-hit` asks Haiku once per removal per collection. Only `covered: yes` clears it. Every behavior must still be asserted in the diff or the diff must remove that production behavior. Missing, malformed, negative or uncertain replies block. A deleted test file without a candidate replacement blocks immediately. The classifier reads the whole diff up to 100,000 characters, with secrets masked and no line truncation. Larger diffs block. Always-human secret hits still block independently.

**Classifier input limit.** Each complete UTF-8 input, including the question and diff fences, must fit in 256 KiB. This also applies to removed tests, independently of the 100,000-character diff limit. For a larger input, `classify-prepare` records an error in the manifest and writes no input file, so no agent runs for that entry. `classify-collect` carries the error forward for that head. With those results, `policy check` escalates to a person even when the policy would merge.

**Running the `repo/classify` classifier** is the [supervisor-classify](../skills/supervisor-classify/SKILL.md) skill, built to give the narrowest answer it can. `supervisor policy classify-prepare` resolves the policy directory as `policy check` does (`--dir`, else the supervisor config, else an error that says to pass `--dir`), finds the classifier the policies name (`repo/classify`), loads its definition from `.claude/classifiers/classify/` beside the policy file that names it, and writes its input file: its question and the PR's diff, marked as data, and nothing else. The skill has a fresh `supervisor-classifier` subagent answer the input. That agent can only read the one file, sees no other classifier, and is not told about the PR, the policy or the merge. The session writes each reply, which is text from a model that read the PR's diff, to `<dir>/<classifier>.reply` with a file-writing tool, never into a shell command, then runs `supervisor policy classify-answer --out <dir> --name <classifier> --reply-file <dir>/<classifier>.reply`. That reads the file (it must resolve inside `--out`), checks it against the same outputs (an optional `reason` is kept on the result for a person and no condition reads it, so a definition may not name an output `reason`; a bad one never costs the outputs: a string is flattened to one line and cut to 300 characters, and an empty or non-string one is dropped) and writes the same bytes to the manifest's `answer` path only when it is allowed; a refused reply exits 1 with the reason and writes no answer. `supervisor policy classify-collect` checks each answer against the outputs and values the definition allows and writes the valid ones for `--classifiers`. An answer that is missing or not allowed is no result, so the rule's stricter verdict holds. It refuses everything when the PR has a new head, and it writes the pull request and head into the file as `pull`. `policy check` refuses a file whose `pull` is not the head it read, so a result never carries over to a later head. A file written by hand has no `pull` and is not checked this way. `policy check` and `classify-prepare` refuse a policy that names a `repo/<name>` whose `.claude/classifiers/<name>/` folder is missing, as the product refuses it: the policy is invalid and decides nothing until the name is fixed. They also refuse a read the definition cannot give: an output it lacks, a bare name when it has several outputs, an ordering operator on a `criteria` output, or a value outside its `values` or `min` to `max`. A definition that is itself invalid is left to `classify-prepare`, which lists it with the reason. A definition may set `version`, `description`, `model`, `prompt` (or a `prompt.md`) and `outputs` (`criteria` and `ordinal` with `values`, `numeric` with integer `min` and `max`). A definition that sets `inputs`, `tools` or `budget`, a call that passes inputs, a versioned call (`repo/classify@<N>`), or a `repo/<name>` other than `repo/classify` (a pull request has one classifier) has no result, and the manifest lists it with the reason.

**Mapping a final review to `claude/code_review`.** When any loaded policy names `claude/code_review`, `classify-prepare` marks `codeReview: true` in `manifest.json` (without reading the diff when there are no `repo/<name>` classifiers). `classify-collect` then reads the pull request's reviews from GitHub and maps the newest submitted final review of that head from the trusted reviewer (`--reviewer <account>`, or `finalReview.reviewer` in config; `<slug>[bot]` reads as `bot:<slug>`) to `claude/code_review` in `classifiers.json`. Only reviews by that account carrying a `<!-- final-review sha=<head> verdict=<V> effort=<E> -->` marker (whose `commit_id` and marker `sha` both match the head, and whose latest review was neither dismissed nor skipped) count; without a trusted reviewer or a matching review, or when the latest final review is skipped or malformed, `claude/code_review` is omitted so the policy fails closed:

- **Effort -> `level`:** `low` -> `quick`, `medium` -> `standard`, `high` -> `deep`.
- **Verdict -> `value`:** `Approve` -> `pass`; `Comment` or `Request-Changes` -> `fail`. `Skipped` produces no result (a skipped review never inspected the head, so a rule requiring `claude/code_review` stays unmet).
- **Findings -> `severity`:** `no findings` -> `none`; highest finding severity from the `Reviewed` summary line (`low` -> `low`, `medium` -> `medium`, `high` -> `high`, `blocking` -> `critical`). If the summary line is missing or cannot be parsed, `severity` is left out so severity conditions stay undecided.

**Trust boundary of `merge-record --classifiers`.** `supervisor state merge-record` accepts the file `classify-collect` wrote, and takes its `repo/<name>` answers on trust: only the classifier skill's narrow subagents produce them. It refuses a file whose `pull.head` is not `--head`. It never takes `claude/code_review` from the file, because that is a fact on GitHub: it drops any entry for it and maps the final review of `--head` itself, as above, with `finalReview.reviewer` from the config.

## Trying a rule in shadow

A new rule can run as a dry run before it enforces. Its `purpose` goes in the config's `mergeAuthority.shadowRules`; the policy file is unchanged and stays valid `approvals.yml`, with no new key on the rule. The match is the rule's `purpose` string, exact, in any loaded policy file.

The check evaluates the head twice. First with the shadow rules' approval ignored, as it enforces today. A head that merges that way merges as before, whether or not a shadow rule would also have approved it. Only when it does not merge, and would merge with the shadow rules in force, is the next step `shadow`: the supervisor does not merge, and `nextStep.rules` names the shadow rules the merge depends on. The exit code is 1, and `merge-record` refuses it like any next step other than `merge`. A head the shadow rule would not merge either (a `comments` verdict, an unmet seat, a blocker), or whose evaluation has `authorOnlyWarnings`, gets the enforcing result unchanged. One exception keeps the dry run reachable: a head that only shadow rules cover would escalate with "No rule applies" while the review or classifier result the shadow rule waits on is still missing. When the full evaluation's next step is `request_review` or `collect_classifiers` instead, and there is no blocker or author-only warning, that step is returned so the review is requested and the dry run can report once it lands. Neither step merges, and `merge-record` checks the head again. A `shepherd` step is never passed through this way, because running pr-shepherd can merge; it keeps the enforcing result (escalate).

Shadowing only takes away approval. A shadow rule's verdict still counts when it holds or blocks, and so do its seats, its overrides that hold or block, and a condition it cannot read; only an approving verdict is ignored, so the rule contributes nothing where it would approve. Another rule that approves the same paths therefore decides as it would if the shadow rule did not exist, and a shadow rule can never make a head easier to merge. Naming a required always-human rule in `shadowRules` changes nothing for it.

A rule leaves shadow when a person removes its `purpose` from the list. The dry run is evaluated on every check and stores nothing. It applies to `supervisor policy check <owner>/<repo> <pr>`, the `policy_check` MCP tool, and `--input` with collected facts, not to the bare evaluator.

## The author trap

Agents push under a person's login, so that person is the author of the agents' PRs. The author fills a seat without approving. So a bare `seats: 1` is met by the agent's own PR, with nobody looking. A rule that means "reviewed" names the reviewer: `[{ count: 1, from: "bot:<review app>" }]`. The evaluator flags any rule whose seats the author alone can fill.

An always-human rule says `claude: comments`, so the supervisor never merges what it matches and a person does. Always-human rules are inherited: a repository policy can add to them, and the supervisor refuses a policy that lacks the always-human rules the config requires. By default it requires none.

### The always-human rules a supervisor policy must have

Loading the supervisor policy fails unless its root file sends each required path to a person. The required paths come from `mergeAuthority.requiredAlwaysHuman` in the config. The list is empty by default, so nothing is required and any policy loads. A policy directory with no root `.claude/approvals.yml` is still refused. The error names the file, the class of path, and the sample paths no rule matched. A rule counts as always-human only when all of these hold:

- it is marked `nested: inherit`, on the rule or at the top of the file, so it still holds below a repository's own file
- it is enforced, not in `mode: observe`
- it has no `if`, so it applies to every PR
- its verdict, alone and under each override, is `claude: blocks`, or `claude: comments` with at least one seat that only a person can fill (a verdict with no seats, or only a bot's, asks nobody)

There are two exceptions, both for a workflow action bump.

**By code.** `pr/pinned_actions_only = true` holds when every changed file is under `.github/workflows/` or `.github/actions/` and every changed line moves an existing action to another full 40-hex commit SHA. An action swapped, added or removed, a tag or branch ref, a changed indent, a version comment changed on its own, any other changed line, or any other changed file makes it false. It reads lines, not YAML, so it cannot tell a `uses:` line inside a block of text from a real step. An always-human rule whose paths are all workflow paths may have an override that approves on it, alone or as a term of an AND. Put that override before one that reads a classifier, so no classifier is asked. The override must keep at least one seat, or the rule does not count as always-human: the fact says nothing about whether the new commit is safe. Make it the reviewer's seat. For example:

```yaml
- purpose: Workflow changes go to a person, except pinned action updates.
  paths: ['.github/workflows/**', '.github/actions/**']
  nested: inherit
  verdict: { claude: comments, seats: [{ count: 1, from: humans }] }
  override:
    - if: 'ALL pr/authors = bot:dependabot AND pr/pinned_actions_only = true'
      verdict: { claude: approves, seats: [{ count: 1, from: 'bot:<review app>' }] }
```

**By the single classifier.** The same change can be judged there, like every other criterion. A change whose only edits in workflow files (`.github/workflows/**`, `.github/actions/**`, release workflows included) are `uses:` refs that end at a full 40-hex commit SHA is a dependency bump, like a lockfile: it covers the ref or version, its pinned SHA and the trailing version comment (`uses: owner/action@<40 hex> # v5.3.0`). `repo/classify` judges every change in the PR's diff, across all files, not only the workflow lines, and answers `merge` only when no criterion needs a person: for a workflow diff that means each change is a SHA-pinned `uses:` ref update or a dependency version update in a manifest or lockfile, never an added or removed dependency or a non-version manifest field (lockfile resolution and integrity changes count only when they result from an existing dependency version update). A tag or branch ref (`@v5`, `@main`), a SHA replaced by a tag, a changed step, `run:` script, `with:` input, permission, secret, env, signing, trigger (`on:`), runner or job, and an added or removed `uses:` step (a new action counts as a new step) make it answer `needs-human`, so they stay always-human. An always-human rule's override may approve only when its `if` cannot hold unless `repo/classify = merge`, either alone or as a term of an AND (`ALL pr/authors = bot:dependabot AND repo/classify = merge`). Apart from the fact above, any other approving override fails the check, including one gated on any other classifier. With no result, an incomplete one, or any outcome but `merge`, the override does not hold and the rule's verdict, a person, stands. Keep the rule's paths to workflow files, so the override never opens migrations, payments or signing.

Each requirement is a name and sample paths, because two globs cannot be compared but a glob can be tested against a path. `EXAMPLE_ALWAYS_HUMAN` in `src/policy/always-human.ts` is an example list. The eval and the tests pass it. An installation might require something like this:

| Required                | Sample paths a rule must match                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| CI workflow definitions | `.github/workflows/ci.yml`                                                                                    |
| Release paths           | `release/publish.sh`                                                                                          |
| Signing paths           | `signing/sign.sh`                                                                                             |
| Policy files            | `approvals.yml` and `approvals.yaml` in `.supervisor/` and `.claude/`, at the root and in `packages/example/` |
| Classifier definitions  | `.claude/classifiers/example/def.yml` and `prompt.md`, at the root and in `packages/example/`                 |

Write the list in the config as `mergeAuthority.requiredAlwaysHuman`, an array of `{ "name": "...", "samples": ["..."] }` with at least one sample each. An installation might copy the table above, or list its own paths such as payments or migrations. Policy files and classifier definitions still reach a person through the protected-file baseline, even with an empty list.

The check applies wherever the CLI loads the supervisor policy: `--supervisor-policy` and `--repo-dir`. Those commands read the config from `$SUPERVISOR_CONFIG`, else `.supervisor.json` in the current directory and, only if absent, in the home directory. Only an exhausted lookup skips the requirement. A missing explicit file or an unreadable or invalid selection (including a dangling link) exits 2. The eval checks its reference policy against the example list. A repository policy is not checked, since the rules it cannot remove are the root's.

## Review depth

The format takes no new keys, so full versus light review is expressed with what exists:

1. **The review level.** `claude/code_review(level=quick|standard|deep)`: a rule on sensitive paths asks for `deep`. code-reviewer picks the depth from the PR; the supervisor cannot ask for one, so a review below the rule's level leaves the rule unmet.
2. **Path rules.** Light paths, such as docs and tests, need only the reviewer bot. Full paths need a person, or two seats. The strictest matching rule wins.
3. **Later, a classifier.** If paths prove a poor guide to risk, the single `repo/classify` classifier can decide from the diff, with a further outcome for review depth. With no result, the stricter verdict holds.

An attended orchestrator session that owns a repository's merges runs the check on its own PR with the [supervisor-merge-check](../skills/supervisor-merge-check/SKILL.md) skill, and journals a carve-out proposal when the policy itself refuses a class of change it judges safe. A proposal grants nothing.

## What the evaluator tells an agent

`supervisor policy check <owner>/<repo> <pr>` reads the PR from GitHub through `gh api` and prints:

- the head it read
- the rules that apply
- the verdict
- the seats and who must fill them
- which seats are filled on the current head
- the review depth asked for
- whether pr-shepherd would merge that head
- the next step: merge, request a review at a given depth on that head (`request_review`, also when the only unmet seats are a bot's to fill), escalate to a person, collect classifier results (`collect_classifiers`, when a result that is missing is the only thing keeping a rule from a better verdict, or when an uncertain diff hit has no answer: its `missing` entry is `supervisor/timeout-hit#<hash>`, `supervisor/run-setting-hit#<hash>`, `supervisor/settings-file-hit#<hash>` or `supervisor/removed-test-hit#<hash>`, answered by the built-in hit classifier, which a repository cannot replace), or `shadow` when only a rule listed in `mergeAuthority.shadowRules` would let it merge (see [Trying a rule in shadow](#trying-a-rule-in-shadow)), or run pr-shepherd when the policy allows the merge but the head is not ready

It exits 0 only when the next step is merge. `--json` prints the same as one object, with the policy's own answer in `policyNextStep` and the final one in `nextStep`. `--fields <names>` (also on `classify-prepare`) prints only the named fields of that object as JSON, for example `--fields nextStep.action,blockers`; `a.b` reads `b` inside `a`, and an unknown field is an error naming it. An unknown option prints a one-line error, not the usage text.

**A missing classifier result.** When reading a rule's overrides stops because a classifier has no result, the rule keeps its own verdict and the output says why, so a missing result is not mistaken for a condition that failed. The text output adds a line under the file, for example `Test only: override 1 not read: repo/trade_off has no result (run supervisor-classify)`, and `--json` adds `stoppedAt: {"override": 1, "missing": ["repo/trade_off"]}` to that rule's entry in `files[].rules[]` (`override` counts from 1; `missing` names each classifier of that override with no result). A rule whose own `if` has a classifier with no result is not applied; it is listed as `rule condition not read: ...` and in `files[].ifNotRead` as `{purpose, sourceFile, missing}`. Neither field changes the verdict. When such a result is the only thing keeping the check from merging (no other rule blocks or comments, no file is uncovered, and nothing else blocks), the next step is `collect_classifiers` with the `missing` classifiers, not `escalate`: run [supervisor-classify](../skills/supervisor-classify/SKILL.md) and check again. When no eligible read-only classifier agent exists to answer a missing classifier (a harness whose plugin loads skills only, such as Codex), check again with `--classifiers-unavailable <names>` (comma-separated, repeatable): a `collect_classifiers` step that waits on any named classifier becomes `escalate` with a reason that names it, since collecting again would never give a result. Other steps and classifiers that can still be answered are unchanged; the flag only ever sends a PR to a person. Collecting cannot widen merge authority, because the check decides again with the results in.

**What it reads.** Every caller gets the same input for the same head, because the command builds it:

| Input                                              | From GitHub                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `changedFiles`                                     | Every changed file, and a renamed file's previous name as well                                                                                                                                                                                                                                                                                                                                                          |
| `facts.filesChanged`, `filesAdded`, `filesRemoved` | Counts of the files, and of those added and removed                                                                                                                                                                                                                                                                                                                                                                     |
| `facts.diffLines`                                  | Additions plus deletions                                                                                                                                                                                                                                                                                                                                                                                                |
| `facts.openedBy`                                   | The account that opened the PR                                                                                                                                                                                                                                                                                                                                                                                          |
| `facts.authors`                                    | The opener and every commit author's login                                                                                                                                                                                                                                                                                                                                                                              |
| `facts.approvedBy`                                 | Each reviewer whose latest decision is an approval of the current head. A later request for changes or a dismissal cancels an approval; a later comment does not. An approval of an earlier head does not count, even when GitHub has moved its `commit_id` onto a head force-pushed after it: the head named in a final-review marker decides, and an approval without a marker must be newer than the last force-push |
| `facts.base`, `facts.repository`                   | The base branch and `<owner>/<repo>`                                                                                                                                                                                                                                                                                                                                                                                    |
| `facts.pinnedActionsOnly`                          | Whether the diff only moves existing workflow actions to other SHA-pinned refs; left out when the diff cannot be read                                                                                                                                                                                                                                                                                                   |
| `facts.teams`                                      | The members of each `<org>/<team>` the policy names                                                                                                                                                                                                                                                                                                                                                                     |
| `facts.writers`                                    | Only when a policy names `writers`: the opener, authors and approvers with admin, maintain or write permission on the repository, read live each check (a 404 means not a writer)                                                                                                                                                                                                                                       |
| `classifiers`                                      | Not collected by `policy check`. `--classifiers <json>` supplies them, as `policy classify-collect` writes them; without it a rule that waits on a classifier stays undecided                                                                                                                                                                                                                                           |

A GitHub App is written `bot:<app slug>`, so `dependabot[bot]` is `bot:dependabot`. A person whose login is `dependabot` stays `dependabot`. No title, body, comment or commit message is read.

**Bot commit authors must be verified.** Anyone with push access can write a bot's name and email into a commit's author or committer, and GitHub maps it to the bot's login. A commit whose author is a bot (`type: Bot` or a `[bot]` login) counts as that bot in `pr/authors` only when GitHub reports `commit.verification.verified` as true and the committer login is `web-flow` (GitHub signing the commit itself, as it does for Dependabot updates) or the bot itself. The commits API names no signer beyond that, so this is the strongest check available; it does not prove the signature is GitHub's own key. Otherwise the commit's author is treated as unknown, exactly like an author with no GitHub login. A person's commit needs no signature.

**When it refuses.** The command exits 2 and evaluates nothing when it cannot read the PR whole: more files than the API lists (3000), a file or commit list shorter than the PR's own count, a team or a permission it cannot read, or a head that moved while it read.

**What holds a merge the policy allows.** `--json` lists these:

- **A blocker** makes the next step `escalate`: a commit whose author has no GitHub login, a commit that claims a bot author without a verified signature, a PR that is not open, or a draft. With an author unknown, `facts.authors` is left out, so a condition on `pr/authors` stays undecided.
- **An unmet bot seat** makes the next step `request_review` (at the review depth, or `standard`) when the verdict approves and every unmet seat names only bots (`bot:<app>` or `bots`). Only the final reviewer can fill it, so no person is needed: request a final review of the head. If any unmet seat can be filled by `humans`, a named person or a team, the next step is `escalate`. The reason counts each distinct seat once, as the seat lines print it. `request_review` wins over `shepherd`: a missing review and pending pr-shepherd work are independent, and the review request does not wait on CI.
- **pr-shepherd not ready** makes the next step `shepherd`: the policy allows the merge, but pr-shepherd's read-only `status` does not answer `merge` for this head. That covers a pending or failing check, a missing review, a branch rule and any other reason pr-shepherd would not merge. The next step is to run pr-shepherd on the PR. A person is not needed, so it is not `escalate`. The result's `readiness` is `{ ready, action, summary? }`: pr-shepherd's action, whether it is `merge`, and its one-line reason when it gave one. An answer with no head, or a failed call, is never ready; a failed call exits 2. A head that moved while pr-shepherd read it exits 2.

When `--dir` is left out, `supervisor policy check` resolves the policy from the supervisor configuration (`$SUPERVISOR_CONFIG`, else `.supervisor.json` in the current directory and, only if absent, in the home directory) the same way the `policy_check` MCP tool does: `mergeAuthority.policy` resolved against the config file's real path (loaded as the supervisor policy), and—unless `--repo-dir` is given—`<checkoutRoot>/<repo>` from the matching scope when that directory exists. Passing `--dir` explicitly skips resolving the policy directory and checkout from the config (no implicit layering) in either PR mode or `--input` mode: it evaluates only `--dir` (plus `--repo-dir` when explicitly passed), while the config's `mergeAuthority.requiredAlwaysHuman` floor still applies when `--supervisor-policy` or `--repo-dir` is given. Explicit values always win.

pr-shepherd reads its `.pr-shepherdrc.yml` from a checkout of the target repository: `--repo-dir` when given, else the configured `<checkoutRoot>/<repo>` checkout when `--dir` was omitted and that directory exists, else the current directory.

**The decision log.** Every check of a real pull request that `policy check <owner>/<repo> <pr>`, `state merge-record` and `state merge-stack` run appends one JSON line to `<stateDir>/policy-log.jsonl` (the config needs a `stateDir`; `--input` evaluations and the MCP tool write nothing). The line holds the time, `pr`, `head`, the source command, the `outcome` (`merge`, `person`, `blocked`, `closed`, `pending` or `held`; `closed` is a check of a pull request that was already merged or closed, kept in the log but not a policy decision, and older entries say `blocked` for these; the log records no final outcome, Phase P reads how a held PR ended from GitHub; `held` means `merge-stack` held a stack layer on a readiness check, before or after its policy check, so the entry has `hold` instead of `nextStep` and `policyAction` and is not a policy decision; it is kept in `<stateDir>/policy-holds.jsonl`, not `policy-log.jsonl`, so a CLI from before `held` still reads the log, and `policy log` reads both), `nextStep` with its reason, `policyAction` (the policy's own answer before pr-shepherd and blockers), the applied `rules` with the override index or the classifier result a rule was stopped on, the `classifiers` answers with their `reason`, `clearedHits`, the `seats` and who filled them, `blockers`, `authorOnlyWarnings`, `uncoveredFiles` (changed files no rule covers), `unapprovedFiles` (changed files whose verdict is not `approves`, so a file a rule asks only for comments on is in it too; left out when there is none), `readiness`, and, for `merge-record` and `merge-stack`, `recorded` (whether the merge record was written; an allowed check whose record failed, and every layer of a refused stack, say `false`). Free text is cut to 500 characters. The file is replaced atomically under `policy-log.lock` and keeps the newest 1000 entries; a failed write warns on stderr and never changes the check. `supervisor policy log [--since <iso>] [--repo <owner/repo>] [--pr <owner/repo#N>] [--outcome merge|person|blocked|closed|pending|held] [--json]` prints it, for reviewing on a schedule which pull requests merged on their own and which went to a person, and why.

`--print-input` prints the collected input, with the head, `readiness` and the blockers, and evaluates nothing. `supervisor policy check [--dir <policy dir>] --input <json>` evaluates a written input file instead, for dry runs and the eval. A written input has no readiness and no blockers. An input that `--print-input` printed carries both, and they hold the merge on replay as they did live. An input with the old `checks` key is refused: print it again.

`--repo-dir <checkout>` layers the repository's own policy files below the supervisor policy (and sets where pr-shepherd reads its config). Keep both explicit `--repo-dir` checkouts and configured `<checkoutRoot>/<repo>` checkouts on the default branch, never on a PR's head. Without an explicit or configured checkout, the policy directory alone is evaluated.

`supervisor policy explain <dir> [path] [--repo-dir <checkout>]` describes the policy without a PR. Under `policyEngine: "compare"` the check also reads the Claude Approvals check and reports any disagreement.

### The `request_review` round trip

When `nextStep.action` is `request_review`, the policy approves the PR once its bot seat (or `claude/code_review` classifier) is satisfied on the current head:

1. **The request:** the supervisor requests a final review of that head once per head (tracked in `escalations` as `final-review:<owner>/<repo>#<N>@<head>`), using `finalReview.request`, tried in order: `label` adds `finalReview.label` (default `final-review:requested`) with the REST endpoint `gh api --method POST repos/<owner>/<repo>/issues/<N>/labels -f 'labels[]=<label>'`, removing and re-adding it if present from an older head and skipping a PR that carries `final-review:in-progress`; `session` messages the standing final-reviewer session (such as the `code-reviewer` loop session) with the PR, head SHA and `nextStep.depth`, and with `label` listed it is only the fallback when the label cannot be added. The label carries no depth, so the reviewer picks its own. The supervisor leaves the PR ready, reports `awaiting-final-review`, and does not block waiting.
2. **The reviewer's review on the head:** the final reviewer inspects that exact head SHA and submits its review on GitHub (an approval that fills the `bot:<review app>` seat, and/or a review body carrying the `<!-- final-review ... -->` marker for `claude/code_review`).
3. **The next policy check sees the seat filled:** when a later sweep runs or a review event wakes the loop, `supervisor policy check` (or `policy_check`) reads the updated reviews for that head from GitHub and sees the bot seat filled (and with `classify-collect`, maps the final review to `claude/code_review`).
4. **pr-shepherd reports ready:** if `readiness.ready` is still false (for example `triage` or `wait`), `nextStep` becomes `shepherd` — the supervisor runs `pr-shepherd` on the PR until the head is ready (except for a native stack layer, whose one-PR answer never changes: first tell whether the PR is a layer of a native stack, from `stackHandoff`, a reason that names the stack, or the stack membership the loop reads; then apply the CLI version gate. On a CLI older than 0.5.27, which never sets `stackHandoff`, do not rerun the check: leave the stack for a person and report that it needs a CLI upgrade. On 0.5.27 or newer, a layer with `stackHandoff` set goes to the stack procedure in step 5, `supervisor state merge-stack`, and a stack layer without it is a real wait, such as CI pending or open threads). Any new commit pushed during triage starts a fresh round trip for the new head. Once `pr-shepherd` answers `merge` for the reviewed head, the next policy check returns `nextStep.action: "merge"`.
5. **The merge:** the supervisor writes the merge record (`supervisor state merge-record`), which runs the check again itself from the supervisor config and records only when it allows the merge (and verifies `finalReview.status` when configured) and merges through `pr-shepherd`, all as one `&&` chain outside the harness sandbox: `supervisor state merge-record ... && supervisor stop --status && <the merge command pr-shepherd printed>`, so a permission classifier that sees commands but not their exit codes can see that a failed guard blocks the merge (never split the chain or wrap it in a script). A native stack merges only through `supervisor state merge-stack`, never a raw `gh stack merge`: it runs that same policy evaluation on every open layer at its live head, with its own readiness test in place of the one-PR one (pr-shepherd always refuses a native stack layer there): CI, review threads and drafts must pass, and the layer must not be in the merge queue, the bottom open layer must target the stack's trunk (a partly merged stack waits until it does), must have a known queue state (a GraphQL stack read) and a current READY receipt, writes one record per layer only when all pass (its `policy check --json` answers such a layer `shepherd` with `stackHandoff: {stack, layer, of}` set, the field the loop routes on) (and the stack is unchanged), and prints the `pr-shepherd apply merge --expected-stack` command with the recorded heads, which the attended session runs as `supervisor stop --status && <that command>`. pr-shepherd checks those heads before it submits, but the GitHub request it creates is bound only to the top head, so a push to a lower layer after that last check can still be merged (a pr-shepherd limit: [ratchet-stack#267](https://github.com/jongleberry/ratchet-stack/issues/267)); after applying, push nothing to a lower layer until the stack has merged. A loop-only stop (`supervisor stop --loop`) leaves `merge-record`, `merge-stack`, and `stop --status` working, so it never blocks these chains.

### The `policy_check` MCP tool

`supervisor mcp` exposes `policy_check` so a worker can ask what its PR needs. It runs the same check as `supervisor policy check <owner>/<repo> <pr> --dir <policy-dir> --supervisor-policy [--repo-dir <checkout>] --json` and returns the same JSON object — verdict, seats, review depth, readiness, blockers, `policyNextStep`, and `nextStep` for the current head — both as `structuredContent` and as JSON text in `content`. When the PR, config, policy, or arguments cannot be read or validated, it returns `isError: true` with the reason.

- **`repository`** (required): `<owner>/<repo>`.
- **`pr`** (required): pull request number.

Everything that decides the verdict comes from the supervisor configuration (`$SUPERVISOR_CONFIG`, else `.supervisor.json` in the working directory and, only if absent, in the home directory), never from tool arguments: the server resolves `mergeAuthority.policy` against the real path of the config file's directory as the supervisor policy, enforces `mergeAuthority.requiredAlwaysHuman`, and layers `.supervisor/approvals.yml` (and locates `.pr-shepherdrc.yml`) from `<checkoutRoot>/<repo>` when a matching scope configures `checkoutRoot` and that directory exists. Any extra argument (such as a policy directory, checkout path, or classifier results) is refused.

## A sketch

Placeholders are in angle brackets; a real file cannot hold them.

```yaml
version: 1
locals:
  reviewed: [{ count: 1, from: 'bot:<review app>' }]
rules:
  - purpose: 'Nothing merges on its own unless a carve-out applies.'
    paths: ['**', '!**/test/**', '!docs/**']
    verdict: { claude: comments, seats: 1 }
    override:
      - { if: 'ALL pr/authors = bot:dependabot', verdict: { claude: approves, seats: '@reviewed' } }
      - { if: 'repo/classify = merge', verdict: { claude: approves, seats: '@reviewed' } }
  - purpose: 'Test-only and docs-only changes merge once the reviewer approves.'
    paths: ['**/test/**', 'docs/**']
    verdict: { claude: approves, seats: '@reviewed' }
  - purpose: 'Always a person: CI workflows, unless only SHA-pinned action refs moved.'
    paths: ['.github/workflows/**', '.github/actions/**']
    nested: inherit
    verdict: { claude: comments, seats: 1 }
    override:
      - if: 'ALL pr/authors = bot:dependabot AND repo/classify = merge'
        verdict: { claude: approves, seats: '@reviewed' }
  - purpose: 'Always a person: release and signing, migrations, payments.'
    paths: ['**/release/**', '**/signing/**', '**/migrations/**', '**/payments/**']
    nested: inherit
    verdict: { claude: comments, seats: 1 }
  - purpose: 'A change to merge rules always goes to a person.'
    paths:
      [
        '**/.supervisor/**',
        '**/.claude/approvals.yml',
        '**/.claude/approvals.yaml',
        '**/.claude/classifiers/**',
      ]
    nested: inherit
    verdict: { claude: comments, seats: 1 }
```
