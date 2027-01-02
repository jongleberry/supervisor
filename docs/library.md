# Library

Each module below is a public import path with types, and each has a command that does the same. The package is ESM and needs Node.js 24. A rename or removal here is a breaking change, released as a new minor version while supervisor is at `0.x`. Any other path in the package is private.

[Back to the README](../README.md)

Functions that read GitHub or pr-shepherd, and those that read a pull request with Git, take what they run as an argument, so a caller can limit it or replace it in a test. Pass `runProcess`, which each of those modules exports, to run the real commands. Only `createPullRequest`, `updatePullRequest` and `reportOwnership` (with `applyTo`) in `pr` change anything on GitHub.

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

## `@jongleberry/supervisor/config`

Reads the supervisor config: `$SUPERVISOR_CONFIG`, else `.supervisor.json` in the directory, else `~/.supervisor.json`.

```ts
import { ghRead, listSelected, loadConfig, runProcess } from '@jongleberry/supervisor/config'

const { config } = await loadConfig(process.env, process.cwd())
const owners = await listSelected(ghRead(runProcess), config.scopes)
```

| Function                  | Does                                                                             | Command                                         |
| ------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------- |
| `loadConfig`              | Loads and validates the config, with its defaults filled in                      | The load in each command                        |
| `resolveConfigPath`       | Returns the path `loadConfig` reads                                              | `supervisor config validate` with no file       |
| `requireStateDir`         | Returns the configured `stateDir`, and throws when there is none                 | The same check in each command that needs state |
| `validateConfigFile`      | Returns each error in a config file                                              | `supervisor config validate <file>`             |
| `validateConfigData`      | The same, for parsed JSON                                                        | `supervisor config validate <file>`             |
| `resolvePolicyFromConfig` | Returns the policy directory and settings the config names for a repository      | The lookup in `policy check` without `--dir`    |
| `listSelected`            | Lists the repositories the scopes select, without archived and disabled ones     | `supervisor repos`                              |
| `inactiveReason`          | Says why a repository cannot take work, or returns undefined                     | `supervisor repos --check <owner>/<repo>`       |
| `ghRead`                  | Makes the GitHub reader that `listSelected` and `inactiveReason` take, from `gh` | None                                            |
| `runProcess`              | The same function as in `diff`                                                   | None                                            |

## `@jongleberry/supervisor/merge`

Records a merge before it is made, and refuses one the policy does not allow. It never merges.

```ts
import { loadConfig, requireStateDir } from '@jongleberry/supervisor/config'
import * as merge from '@jongleberry/supervisor/merge'

const loaded = await loadConfig(process.env, process.cwd())
const record = await merge.recordMerge(
  { pr: 'jongleberry/supervisor#500', head, review, alwaysHuman },
  {
    dir: requireStateDir(loaded),
    loaded,
    env: process.env,
    run: merge.runProcess,
    shepherdStatus: merge.shepherdStatus,
    shepherdStack: merge.shepherdStack,
    now: () => merge.timestamp(new Date()),
  },
)
```

| Function           | Does                                                                                                              | Command                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `recordMerge`      | Runs the policy check on a head, and records the merge only when it answers `merge`                               | `supervisor merge record`  |
| `recordStackMerge` | The same for every open layer of the pull request's stack, also those above it, and returns the one merge command | `supervisor merge stack`   |
| `listMergeRecords` | Lists the recorded merges                                                                                         | `supervisor merge records` |
| `shepherdStatus`   | The same function as in `policy`                                                                                  | None                       |
| `shepherdStack`    | Asks pr-shepherd, read-only, for the layers of a native stack                                                     | The read in `merge stack`  |
| `timestamp`        | Formats a time the way the state keeps it, for `now`                                                              | None                       |
| `runProcess`       | The same function as in `diff`                                                                                    | None                       |

A set stop switch throws `StoppedError`, and a refused merge throws `StateError`.

## `@jongleberry/supervisor/ci`

Keeps a ledger of finished CI jobs in the state directory, and reports on it.

```ts
import { missRateReport, runProcess, scanRepository } from '@jongleberry/supervisor/ci'

const now = new Date()
const retentionDays = 14
const repository = 'jongleberry/supervisor'
const scanned = await scanRepository({
  dir: undefined, // or the state directory, to keep the ledger
  repository,
  run: runProcess,
  now,
  retentionDays,
  floor: 1000,
})
const period = { start: '2026-12-28', end: '2026-12-31' }
const report = await missRateReport(runProcess, { ...scanned, ...period, now, retentionDays })
```

| Function         | Does                                                                                     | Command                                                    |
| ---------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `scanRepository` | Reads a repository's finished runs into the ledger, and returns both the scan and ledger | `supervisor ci scan <owner>/<repo>`                        |
| `ingestEvents`   | Adds the finished jobs the hook-harness relay reports to the ledger                      | `supervisor ci ingest`                                     |
| `missRateReport` | Reports a period's failed jobs and test-plan verdicts, and what the ledger may miss      | `supervisor ci miss-rate <owner>/<repo> --start … --end …` |
| `runProcess`     | The same function as in `diff`                                                           | None                                                       |

## `@jongleberry/supervisor/flake`

Judges flakes from a ledger that `scanRepository` of `ci` returned. It reads no network and no files.

```ts
import { flakeVerdict } from '@jongleberry/supervisor/flake'

const { closable, incomplete } = flakeVerdict(
  { ...scanned, now, retentionDays, stateless: true },
  { workflow: 'ci.yml', job: 'test', threshold: 20, exclude: [] },
)
```

| Function          | Does                                                                                                                   | Command                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `flakeVerdict`    | Says whether a flake of one job in the scanned repository can be closed; after an incomplete scan it never says it can | `supervisor flake status <owner>/<repo> --workflow … --job …` |
| `discoverRetries` | Lists the jobs that passed on a retry                                                                                  | `supervisor flake status <owner>/<repo> --workflow …`         |

## `@jongleberry/supervisor/prepush`

Looks for private text in the commits about to be pushed.

```ts
import { loadDenylist, scanOutgoingCommits } from '@jongleberry/supervisor/prepush'

const denylist = await loadDenylist(process.env)
if (denylist.status === 'missing') throw new Error(`no denylist at ${denylist.path}`)
const matches = await scanOutgoingCommits(process.cwd(), denylist.entries)
```

| Function              | Does                                                                    | Command                      |
| --------------------- | ----------------------------------------------------------------------- | ---------------------------- |
| `scanOutgoingCommits` | Returns each match in the diff and the messages of the outgoing commits | `supervisor prepush`         |
| `loadDenylist`        | Loads the private patterns, or says that the file is missing            | The load in `prepush`        |
| `installPrePushHook`  | Writes the pre-push hook of a checkout                                  | `supervisor prepush install` |

These run `git` themselves, in the directory they are given.

## `@jongleberry/supervisor/state`

Sets and reads the stop switch, and reads and writes the state that a supervisor loop keeps in its state directory.

```ts
import { loadConfig, requireStateDir } from '@jongleberry/supervisor/config'
import { finishSweep, recordRoute, startSweep, timestamp } from '@jongleberry/supervisor/state'

const dir = requireStateDir(await loadConfig(process.env, process.cwd()))
const now = () => timestamp(new Date())
await startSweep(dir, { id: 'sweep-1' }, now) // throws when another sweep is running
await recordRoute(dir, { what: 'example-org/example-repo#12', to: 'repo-session' }, now)
await finishSweep(dir, { id: 'sweep-1' }, now)
```

| Function                 | Does                                                                               | Command                                |
| ------------------------ | ---------------------------------------------------------------------------------- | -------------------------------------- |
| `setStop`                | Sets the stop switch, which stops the loop and every merge                         | `supervisor stop`                      |
| `setLoopStop`            | Sets the switch that stops only the loop                                           | `supervisor stop --loop`               |
| `readStop`               | Returns the stop switch, or undefined when it is not set                           | `supervisor stop --status`             |
| `readLoopStop`           | The same for the loop's switch                                                     | `supervisor stop --status`             |
| `clearStop`              | Clears the stop switch, and returns what it held                                   | `supervisor resume`                    |
| `clearLoopStop`          | The same for the loop's switch                                                     | `supervisor resume --loop`             |
| `refuseWhenStopped`      | Throws `StoppedError` when the switch is set, for a program that is about to act   | The check in each acting command       |
| `loadState`              | Reads the whole state                                                              | `supervisor state show`                |
| `setValue`               | Sets the value at a path, given as a list of keys                                  | `supervisor state set`                 |
| `appendValue`            | Adds a value to the list at a path, and returns how many it holds                  | `supervisor state append`              |
| `removeValue`            | Removes the key at a path, and returns whether it was there                        | `supervisor state remove`              |
| `startSweep`             | Claims the one running sweep; throws when another holds it or a stop switch is set | `supervisor state sweep-start`         |
| `finishSweep`            | Releases the claim and sets the last-run times                                     | `supervisor state sweep-done`          |
| `releaseSweep`           | Releases the claim of an interrupted sweep                                         | `supervisor state sweep-release`       |
| `recordPromotion`        | Records a promoted pull request or a finished window, and moves the cursor         | `supervisor state promote-record`      |
| `advanceWaitCursor`      | Stores the cursor and the seen events of the last wait                             | `supervisor state advance-hh`          |
| `recordRoute`            | Records where an item was routed                                                   | `supervisor state route`               |
| `annotateRoute`          | Annotates the routed items that match, and returns them                            | `supervisor state annotate-route`      |
| `recordPromptRun`        | Records a scheduled-prompt run and the prompt that is next                         | `supervisor state sp-record`           |
| `planPromptRuns`         | Returns this sweep's scheduled-prompt rotation; writes nothing                     | `supervisor state sp-plan`             |
| `setNextPrompt`          | Sets the next scheduled prompt and its lap                                         | `supervisor state sp-next`             |
| `recordReviewedComments` | Adds harvested comment ids, and drops old ones                                     | `supervisor state reviewed`            |
| `addWatch`               | Adds a merge watch                                                                 | `supervisor state watch add`           |
| `listWatches`            | Returns the merge watches                                                          | `supervisor state watch list`          |
| `acknowledgeWatch`       | Marks a watch as handled                                                           | `supervisor state watch ack`           |
| `removeWatch`            | Removes a watch                                                                    | `supervisor state watch remove`        |
| `checkLateReview`        | Returns the unresolved threads and late reviews of one merged pull request         | `supervisor state late-review`         |
| `finishUpdateChecks`     | Removes the queued update checks that a finished check covered                     | `supervisor state update-check-done`   |
| `updateCheckScript`      | Returns the browser script that runs an update check                               | `supervisor state update-check-script` |
| `runProcess`             | The same function as in `diff`                                                     | None                                   |
| `timestamp`              | The same function as in `merge`                                                    | None                                   |

A switch that cannot be read counts as set.

Each function that writes the state holds the state lock for its whole update, and writes nothing when it throws: `UsageError` for an argument it cannot accept, `StateError` for a state or a value of the wrong shape. Their messages name the options of the command. The functions that set or clear a stop switch take no lock, so a held lock never delays a stop.

`now` returns the current time as `timestamp` writes it. It is a function because an update can wait for the lock first.

## `@jongleberry/supervisor/wait`

Waits until an event of a configured repository needs action.

```ts
import { loadConfig, requireStateDir } from '@jongleberry/supervisor/config'
import { runProcess, runWait } from '@jongleberry/supervisor/wait'

const loaded = await loadConfig(process.env, process.cwd())
const { timeout, updateCheckDelay, advance } = loaded.config.eventWait
await runWait(
  {
    dir: requireStateDir(loaded),
    loaded,
    env: process.env,
    run: runProcess,
    now: () => new Date(),
    write: (text) => process.stdout.write(text),
  },
  { timeout, updateCheckDelay, advance },
)
```

| Function     | Does                                                                               | Command           |
| ------------ | ---------------------------------------------------------------------------------- | ----------------- |
| `runWait`    | Waits, gives `write` the summary line and one line per event, and saves the result | `supervisor wait` |
| `runProcess` | The same function as in `diff`                                                     | None              |

It throws `StoppedError` when a stop switch is set, and `UnadvancedError` when the events of the last wait were not marked as handled with `supervisor state advance-hh`.

## `@jongleberry/supervisor/pr`

Checks and writes pull request descriptions with a provenance section, and reports on open pull requests.

```ts
import {
  collectSessionIds,
  createPullRequest,
  primarySession,
  runProcess,
} from '@jongleberry/supervisor/pr'

const ids = collectSessionIds(process.env)
const pull = await createPullRequest(
  {
    repository: 'jongleberry/supervisor',
    head: 'fix-upload-retry',
    title: 'Fix the retry on a timed-out upload',
    body, // needs the sections "## Problem", "## Change" and "## Verification"
    provenance: {
      harness: 'claude-code',
      version: '2.1.0',
      models: ['claude-opus-5-6'],
      session: primarySession(ids) ?? 'none',
      ids,
      role: 'author',
    },
  },
  { env: process.env, cwd: process.cwd(), runProcess },
)
console.log(pull.url)
```

| Function              | Does                                                                                        | Command                                                    |
| --------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `validatePullRequest` | Checks a title and description, and with `pr` audits them against that pull request         | `supervisor pr validate --input <file>`                    |
| `createPullRequest`   | Opens a pull request, and copies its issue's milestone and projects                         | `supervisor pr create --input <file>`                      |
| `updatePullRequest`   | Rewrites a pull request's title, description or provenance, unless the audit fails          | `supervisor pr update --input <file>`                      |
| `auditPullRequest`    | Returns the open issues and milestones that a pull request's description leaves out         | `supervisor pr audit <owner>/<repo> <pr>`                  |
| `listProvenancePulls` | Lists the open pull requests that have a provenance section                                 | `supervisor pr list <owner>/<repo>`                        |
| `reportOwnership`     | Reports the pull requests whose owner is not a live session, and milestone or project drift | `supervisor pr ownership <owner>/<repo> --sessions <file>` |
| `parseSessions`       | Reads the live session list that `reportOwnership` takes                                    | `--sessions` in `pr ownership`                             |
| `collectSessionIds`   | Returns the ids of the session that an environment belongs to                               | `supervisor session-ids`                                   |
| `primarySession`      | Picks the id to record as `provenance.session`                                              | `session` in `session-ids --json`                          |
| `runProcess`          | The same function as in `diff`                                                              | None                                                       |

The first three functions take the arguments of the MCP tool of the same name, check each one, and throw `PrToolError` with a `code`. After `pr-partially-written` the pull request exists: finish it with `updatePullRequest`, and do not create it again. When the config lists provenance fields for the repository, set them in `provenance.fields`.
