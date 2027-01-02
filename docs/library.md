# Library

Each module below is a public import path with types, and each has a command that does the same. The package is ESM and needs Node.js 24. A rename or removal here is a breaking change, released as a new minor version while supervisor is at `0.x`. Any other path in the package is private.

[Back to the README](../README.md)

Functions that read GitHub, Git or pr-shepherd take what they run as an argument, so a caller can limit it or replace it in a test. Pass `runProcess`, which each of those modules exports, to run the real commands. None of these functions changes anything on GitHub.

## `@jongleberry/supervisor/diff`

Reads a pull request's whole diff with local Git.

```ts
import { readPullDiff, runProcess } from '@jongleberry/supervisor/diff'

const { diff, baseSha, headSha } = await readPullDiff(runProcess, {
  repository: 'jongleberry/supervisor',
  pr: 500,
  env: process.env,
})
```

| Function          | Does                                                                                                 | Command                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `readPullDiff`    | Reads the diff and the two commits it compares, in `repoDir` or else in supervisor's own clone       | `supervisor diff <owner>/<repo> <pr>`   |
| `readChangedDiff` | The same, but returns only the diff and refuses an empty one, for a check that must read something   | The read in `diff-check <owner>/<repo>` |
| `fixedGit`        | Wraps a `runProcess` so that a user's or a repository's Git settings cannot change what a diff shows | None                                    |
| `runProcess`      | Runs one external command from an argument list, never through a shell                               | None                                    |

With `head` set, a diff of any other head is refused.

## `@jongleberry/supervisor/diffcheck`

Checks a unified diff. It reads no network and no files, so it works on any diff.

```ts
import { diffQuestions, scanDiff } from '@jongleberry/supervisor/diffcheck'

for (const hit of scanDiff(diff)) console.log(hit.answer, hit.rule, hit.file)
for (const { name, model, input } of diffQuestions(diff).questions) {
  // Give `input` to `model`. It answers with one JSON object, such as {"found": "no"}.
}
```

| Function           | Does                                                                                                       | Command                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `scanDiff`         | Returns each hit: what must go to a person (`escalate`), and what a classifier is asked (`uncertain`)      | `supervisor diff-check`             |
| `scanDiffDetailed` | The same, with the hits that configured exclusions dropped, and whether the diff only moves pinned actions | `supervisor diff-check --json`      |
| `diffQuestions`    | Returns each question the diff raises, with its whole input, and the test changes too large to ask about   | `supervisor diff-questions`         |
| `askedQuestion`    | Returns the question of one `uncertain` hit                                                                | One entry of `diff-questions`       |
| `uncertainOf`      | Keeps the `uncertain` hits                                                                                 | None                                |
| `hitKey`           | Names where the answer to an `uncertain` hit goes                                                          | `key` in `diff-questions --json`    |
| `hitBlockers`      | Turns the `escalate` hits into blockers, one line each                                                     | `blockers` in `policy check --json` |
| `formatHit`        | Prints a hit on one line                                                                                   | A line of `diff-check`              |
| `formatAnswered`   | The same, with its answer                                                                                  | A line of `diff-check`              |

## `@jongleberry/supervisor/policy`

Evaluates a [merge policy](merge-policy.md). It decides and never merges.

```ts
import { runConfiguredPullCheck, runProcess, shepherdStatus } from '@jongleberry/supervisor/policy'

const check = await runConfiguredPullCheck('jongleberry/supervisor', 500, {
  env: process.env,
  cwd: process.cwd(),
  runProcess,
  shepherdStatus,
})
console.log(check.nextStep.action, check.blockers)
```

| Function                 | Does                                                                                         | Command                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `runConfiguredPullCheck` | Checks a pull request with the policy the supervisor config names                            | `supervisor policy check <owner>/<repo> <pr>`                                     |
| `runPullCheck`           | Checks a pull request with the policy in `dir`, and classifier results when given            | `supervisor policy check <owner>/<repo> <pr> --dir <dir>`                         |
| `collectPullCheckFacts`  | Reads the facts a check is made from, without evaluating them                                | `supervisor policy check <owner>/<repo> <pr> --print-input`                       |
| `checkPull`              | Evaluates collected facts, with pr-shepherd's answer and the blockers                        | `supervisor policy check --input <file>`                                          |
| `evaluatePolicies`       | Evaluates the policy alone                                                                   | `supervisor policy check --input <file>`                                          |
| `loadPolicySet`          | Loads and validates the policies of a check                                                  | The load in `policy check`                                                        |
| `prepareClassifiers`     | Writes one input file for each classifier a check of this head needs, and a manifest of them | `supervisor policy classify-prepare <owner>/<repo> <pr> --out <dir>`              |
| `answerClassifier`       | Checks one classifier's reply, and stores it only when it is allowed                         | `supervisor policy classify-answer --out <dir> --name <name> --reply-file <file>` |
| `collectClassifiers`     | Checks every answer, maps the final review, and writes the `classifiers.json` a check reads  | `supervisor policy classify-collect --out <dir>`                                  |
| `discoverPolicies`       | Loads the policy files of one directory tree                                                 | `supervisor policy explain <dir>`                                                 |
| `loadLayeredPolicies`    | Loads the supervisor policy with a repository's own below it                                 | `supervisor policy explain <dir> --repo-dir <checkout>`                           |
| `selectRulesForFile`     | Returns the rules that apply to one path                                                     | `supervisor policy explain <dir> <path>`                                          |
| `readInput`              | Reads a written input file                                                                   | `--input` of `policy check`                                                       |
| `readClassifiers`        | Reads and checks a file of classifier results                                                | `--classifiers` of `policy check`                                                 |
| `shepherdStatus`         | Asks pr-shepherd, read-only, whether a pull request is ready                                 | `readiness` in `policy check --json`                                              |
| `runProcess`             | The same function as in `diff`                                                               | None                                                                              |

The classifier functions write their files only in the directory they are given. `prepareClassifiers` also fetches the pull request's commits, into the checkout or into supervisor's own clone in its cache directory. None of them calls a model: the caller gives each input file to the `model` the manifest names, and passes the reply back.

A merge needs more than a `merge` answer here: record it first with `supervisor merge record`.

## Not public yet

The modules behind `merge`, `pr`, `ci`, `flake`, `prepush`, `wait`, `state` and `config` have no import path yet. [Issue #502](https://github.com/jongleberry/supervisor/issues/502) tracks them.
