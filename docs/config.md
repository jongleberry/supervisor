# Configuration

Everything that can differ between owners, repositories or machines is data in one JSON file per installation. This repository holds the schema and an example with no real names. The file itself is kept in a private config repository, because it names private scopes.

[Back to the graph](graph.md)

- **Shape:** [schemas/config.json](../schemas/config.json) defines every key. The state file `supervisor state` writes has its own schema, [schemas/state.json](../schemas/state.json). [examples/config.example.json](../examples/config.example.json) is a complete file.
- **Location:** the `SUPERVISOR_CONFIG` environment variable names the file. Otherwise the CLI and MCP server try `.supervisor.json` in the current directory, then `~/.supervisor.json` only if the local file is absent. An explicit missing file or an unreadable or malformed file stops lookup.
- **Check:** `supervisor config validate [path]` validates a file against the schema, and uses the same lookup when the path is omitted.

## Paths

Only `mergeAuthority.policy` may be relative to the configuration file, as described under [Who may merge](#who-may-merge). `stateDir` and each scope's `checkoutRoot` expand a leading `~/`, or a bare `~`, to the home directory and are used otherwise as written, so a relative value would follow the working directory: write them absolute or with `~/`. `scheduledPrompts` paths are relative to each repository.

## Defaults and overrides

Top-level values are defaults, and a scope overrides them. `provenance.fields` shows the pattern: the top level lists the fields every [claim](claims-and-taxonomy.md#claims) carries, and one scope can list its own, for example to add the machine name where several machines work on the same repositories.

## Scopes

A scope is one GitHub owner and the repositories the supervisor covers there.

- **`kind`** is `org` or `user`. It matters because GitHub lists an organization's repositories and a user account's repositories through different endpoints, so the wait lists each owner's repositories its own way, then runs one wait over every owner with one cursor. A `user` scope needs `gh` signed in as a user: the wait calls `gh api user` to tell whether the owner is the signed-in account, and that call fails with an installation token or the Actions `GITHUB_TOKEN`, so the wait fails too.
- **`repos`** is `"*"` or a list of names. With `"*"`, `excludeForks` and `excludedRepos` narrow it. With a list, only those repositories are supervised. Archived repositories are always skipped. `supervisor repos [--owner <owner>] [--json]` prints the repositories the configuration selects, with the code preflight and the wait use; `supervisor repos --check <owner>/<repo>` reads one repository live and exits 1 when it is archived or disabled.
- **`mode`** is `enforce` or `report`. `enforce` runs every phase. `report` triages and reports, with no worker PRs and no merges. It suits a scope with outside contributors, where the [untrusted-text rule](guardrails.md) and live collaborator authorization carry more weight. When rolling out a new installation, start in `report` mode and move one scope to `enforce` at a time, smallest first: before switching a scope, run the preflight checks for dispatch targets and labels (`supervisor preflight --enforce-scope <owner>`) as if that scope were already in `enforce`, and approve any harness permission prompt (such as a terminal multiplexer running outside the sandbox) before editing the config. See [skills/supervisor-loop/references/rollout.md](../skills/supervisor-loop/references/rollout.md).
- **`taxonomy`** holds a scope's own milestone and project conventions, such as which project a repository's issues belong to.
- **`prAudit.routePatterns`** lists path patterns that name route files, such as `src/routes/{route}/+page.svelte`, for the supersession audit of `pr_create`, `pr_update`, `pr_validate` and `supervisor pr audit`. `{route}` marks the route path and `*` matches within one path segment; groups and dynamic segments are dropped. It replaces the App Router default for that scope.
- **`prAudit.remainingIssueLimit`** is a positive integer: a milestone or project with at most this many other open issues counts as being completed by a PR, for the `milestone-completion` audit and the project advisory. The default is in the code. The schema caps it, because a milestone with too many open issues to list in full is skipped with a warning instead of audited.

## Journal distill

`distill.sessionDays` is how long a session must be inactive before the journal distill treats it as finished (the distill skill's `inactiveForHours` is that many days times 24). `distill.archive` says whether distilled sessions may be archived. `distill.retroDays` is deprecated and ignored: configs that still set it load, and it should be removed.

## Who may merge

`mergeAuthority` says who may merge at all, and which evaluation to trust. It does not say what a PR needs.

- **`policy`** is the path to the supervisor policy directory. A relative path resolves against the directory of the configuration file after following symlinks (its real path), never against the working directory or the link's own directory. Use the resolved file from the lookup above. Both `supervisor policy check` (when `--dir` is omitted) and the MCP tool `policy_check` resolve `mergeAuthority.policy` this way from the configuration, and resolve the repository checkout from the matching scope's `checkoutRoot` (following the [Paths](#paths) rule above) unless `--repo-dir` is given; passing `--dir` explicitly skips resolving the policy directory and checkout from the config (no implicit layering) in both PR mode and `--input` mode—though `mergeAuthority.requiredAlwaysHuman` still applies when `--supervisor-policy` or `--repo-dir` is given—and explicit CLI flags always win. Merge rules are not in the config file. They live in that policy and in repository policies, in the `approvals.yml` format: see [merge-policy.md](merge-policy.md).
- **`policyEngine`** picks the evaluation: the supervisor's own, the Claude Approvals check, or both compared. See [merge-policy.md](merge-policy.md#staying-compatible-with-claude-approvals).
- **`requiredAlwaysHuman`** (optional) lists the paths the supervisor policy must send to a person, each as a `name` and one or more `samples`. Empty or absent means nothing is required. See [merge-policy.md](merge-policy.md#the-always-human-rules-a-supervisor-policy-must-have).
- **`dismissStaleBotReviews`** (optional) lists GitHub Apps by exact account, for example `["bot:coderabbitai"]`. Omit it or use `[]` to disable dismissal. [Ready and merge](../skills/supervisor-loop/references/ready-and-merge.md) may dismiss an older change request only after verifying every finding is resolved or substantively answered at the current head. People and the trusted final reviewer are always excluded. All merge checks still apply.
- **`shadowRules`** (optional) lists the `purpose` strings of merge-policy rules that run as a dry run. A PR whose merge depends on one is not merged, and the sweep summary lists it as "would have merged" with the rule name. A PR an enforcing rule allows merges as before. Empty or absent means every rule enforces. See [merge-policy.md](merge-policy.md#trying-a-rule-in-shadow).
- **`alwaysHumanExclusions`** (optional) carves a repository out of a built-in always-human **content** rule, for a repository whose fixtures and tests hold text the rule matches but never runs. Each entry is `{ "repo": "<owner>/<repo>", "rule": "<rule name>", "paths": ["<glob>", ...] }`. A hit of that rule, in that repository (case-insensitive), on a changed file whose path matches any glob, is dropped before it becomes a blocker. Hits outside the globs, hits of other rules, and hits in other repositories still block. Only `lock or isolation level` and `irreversible delete` can be named; the schema rejects any other rule name, so path rules (CI, release, signing, key material, secrets files, migrations, payments, privacy), agent and policy files, the secret rules and the CI rules can never be excluded. A glob with no `/` (`*_tests.rs`) matches a file name in any directory. A glob with a `/` matches from the repository root or under any directory, so `fixtures/**` covers `crates/app/fixtures/x.ts`; start it with `/` to anchor it at the root. `*` stays inside one path segment and `**` crosses directories. Excluded hits are not hidden: `supervisor policy check` prints each as "Excluded by mergeAuthority.alwaysHumanExclusions" (and lists them in the JSON `excludedHits`), and `supervisor diff-check <owner>/<repo> <pr>` lists them apart from the hits that block. The same mechanism covers `irreversible delete` on SQL strings in test files (case 5 of jongleberry/supervisor#309). Example:

  ```json
  "alwaysHumanExclusions": [
    {
      "repo": "jongleberry/no-mistakes",
      "rule": "lock or isolation level",
      "paths": ["fixtures/**", "test-cases/**", "**/tests/**", "**/*_tests/**", "*_tests.rs"]
    }
  ]
  ```

- **`hosts` and `models`** are meant to limit merging to named machines and named models, while a session outside them still runs workers and sweeps. Not enforced yet: nothing in the supervisor reads these two keys.
- **`attendedOnly`** (deprecated) is accepted for compatibility with older configuration files and ignored, because a merge always needs an attended session.

## Requesting the final review

`finalReview` says how to ask the final reviewer for a review of a head: `request` lists `label` and `session`, tried in that order. With `label` listed, the supervisor adds the label (`label` names it, default `final-review:requested`) and messages the session only when the label cannot be added; `session` alone messages the session; an empty list requests nothing. The label carries no review depth: the reviewer picks its own, and only a session message names the policy check's depth. Optional `reviewer` names the reviewer's GitHub account (`bot:<app slug>` or `<login>`; `<slug>[bot]` is read as `bot:<slug>` by CLI 0.5.27 or newer (older CLIs need `bot:<slug>`), a bare `<slug>` is not) whose final review `classify-collect` maps to `claude/code_review`. The supervisor requests a review of each head once; for a head that follows an earlier request it removes the label and adds it again.

When `finalReview.reviewer` is set, `supervisor wait` wakes the loop to resume shepherding when that account approves a head the supervisor requested a review for. Without it, approvals do not wake the loop.

Whether a review is required is a rule in the merge policy, not a setting here.

## Event wait

`eventWait` (optional) enables `supervisor wait`, which polls the hook-harness relay in-process through supervisor's bundled `hook-harness` client using credentials from `HOOK_HARNESS_URL` and `HOOK_HARNESS_TOKEN` or `hook-harness login`. The relay URL must use `https:` (`http:` is allowed only for `localhost`, `127.0.0.1`, and `[::1]`).

- **`timeout`** (default `"2h"`) is how long one wait runs before returning `timedOut: true`.
- **`advance`** (default `false`) advances the stored cursor and marks returned event ids seen at return instead of waiting for `supervisor state advance-hh`.
- **`updateCheckDelay`** (default `"10m"`) bounds how long the wait stays idle after a dependency-bot pull request merges cleanly. When `phaseSchedules.A` is set, the wait ignores this delay: the repositories stay in `pendingUpdateChecks` and the Phase A run on its own schedule requests the checks and clears the queue.
- **`updateCheck`** (`"on"` or `"off"`, default `"on"`) set to `"off"` on a host that cannot run the update check's browser step: the wait stops queuing `pendingUpdateChecks` after a dependency-bot merge and never returns `updateCheckDue`, and the sweep reports the affected repositories as not checked.
- **`statusContexts`** (array of commit status context names, default none) makes the wait report a failed or errored commit status whose context is listed, such as `"ci/example: build"`. A status event carries no branch, so the loop checks that the commit is on the default branch before acting. With none listed, no status is watched.
- **`deploymentEnvironments`** (array of GitHub deployment environment names, default none) makes the wait report a failed or errored deployment to a listed environment on the default branch, such as `"staging"` or `"production"`. List only real deploys: a repository's deployments also include environments such as `github-pages` and ones that tools create. With none listed, no deployment is watched. The relay must receive deployment events, which needs its GitHub App to have the deployments permission.
- **`SUPERVISOR_WAIT_INTERVAL`** (environment variable, default `15s`; not a config key) is how often the wait polls the relay, as a duration such as `90s`, `2m`, `1h`, or bare seconds. It bounds how late the loop sees an event. It does not change how many times the wait returns to the agent, except that events arriving within one interval come back in one batch. After a relay error the wait backs off, doubling from this interval up to the 5 minute cap hook-harness sets. Unset or empty keeps 15 seconds; an invalid value or zero fails the wait (exit 1).
- **`hookHarness`** (deprecated) is accepted for compatibility with older configuration files and ignored, because `supervisor` now uses its bundled `hook-harness` dependency directly.

## Sweep cap

`sweepCap` (optional) bounds how much new work one `enforce`-mode sweep creates, so switching a scope from `report` to `enforce` (or recovering from a backlog) drains across sweeps instead of acting in one burst.

- **`issues`** (integer >= `0`, default `10`) is the maximum number of new issues filed in one sweep across all phases.
- **`dispatches`** (integer >= `0`, default `5`) is the maximum number of worker or workspace-agent dispatches in one sweep across all phases (flakes, default-branch failures, dependency-bot update failures, intake, one-off issues, `/fix` commands, and scheduled prompts).

Work over either cap waits for the next sweep, the sweep summary reports how much was held back, and cursors advance only past the work that was actually done. Held-back work never expires: the next sweep's scan window starts at the held-back cursor even when that is older than the phase's usual rolling window. Setting either value to `0` holds back that kind of work while still running the rest of the sweep.

## Scheduled prompts

Phase P, the merge policy review, needs no configuration. A full sweep runs it when `lastPhaseRunAt.P` is missing or over 7 days old; `phaseSchedules.P` gives it its own cron instead. It reads `supervisor policy log` and writes a private report to `<stateDir>/policy-review/<date>.md` with proposals to tighten or loosen the merge policy, and sends one escalation naming it. It never edits the policy.

`scheduledPrompts` (optional) enables Phase G3's round-robin maintenance prompt rotation across selected `enforce`-mode repositories.

- **`glob`** (string) matches the prompt files in each repository, read on its default branch (for example `docs/prompts/scheduled/*.md`). There is no default: without it Phase G3 finds no prompts, and preflight does not check `labels.scheduledPrompt`. Preflight checks that label only in the repositories where the glob matches a file. It lists the directory in front of the wildcard in the same query as the labels: a glob whose wildcard part is one `*` or `?` segment is tested against that directory's files, and any other shape (`**`, a wildcard directory, brackets or braces) counts a repository whenever that directory exists, so a repository holding prompts is never left out.
- **`quota`** (number >= `0`, default `1`) is the maximum number of prompts selected in one rotation window.
- **`history`** (integer >= `0`, default `20`) is how many of the latest completed run records `scheduledPrompts.runs` retains. Pruning also keeps the newest run of every other prompt, so an early finisher's lap is never lost. It must be greater than or equal to `quota` so an interrupted rotation does not evict the lap markers Rotate needs to skip already-completed prompts; configurations with `history < quota` (including when either key uses its default) are refused when validated or loaded.

## Labels

`labels` (optional) configures `followUp` (the label Phase F puts on the issues it files; default `follow-up`, checked by preflight in every repository the same way as `needsHuman`, and Phase F skips repositories reported missing it) `scheduledPrompt` (the label a scheduled prompt's worker puts on its draft PR so a rerun finds it; default `scheduled prompt`, checked by preflight when `scheduledPrompts.glob` is configured, only in the repositories where that glob matches a file on the default branch, and PR-mode scheduled prompts are held back in repositories reported missing it) and `needsHuman`, the label added when escalating a PR or issue to a person in `enforce` scopes. It must already exist in every repository acted on. `supervisor preflight` checks `labels.followUp`, `labels.scheduledPrompt` (in the repositories holding scheduled prompts) and `labels.needsHuman` across `enforce` scopes (and any owner passed via `--enforce-scope <owner>`); `labels.needsHuman` is left out of the check when it is not configured. If `labels.needsHuman` is missing in a repository, preflight reports it (`ok`, detail `missing: ...`, without exiting 1) and never creates it — creating labels is left to a person. Escalation still happens without `labels.needsHuman` (noting the missing label in the summary), and no dispatch is held back for a missing label.

- **`labels.automation`** (deprecated) is accepted for compatibility with older configuration files and ignored. Phase B and the default `supervisor-triage-prs` scope select open PRs by their supervisor provenance section (`supervisor pr list <owner>/<repo>`), not by a label.

## Comment command authorization

Comment commands (`/shepherd`, `/plan`, `/fix`) are authorized live by repository collaborator permission through `supervisor auth check <owner>/<repo> <login>`: only non-bot `User` accounts with push access or higher (`write`, `maintain`, or `admin`) are allowed, API errors fail closed, and nothing is stored in state.

- **`trustedLogins`** (deprecated) is accepted by the schema for compatibility with existing configuration files and ignored; nothing in the supervisor reads it.

## Moving the loop

Stop the source session's loop, let `supervisor wait` exit and confirm no sweep is running on
either host. Takeover accepts expired claims. A person runs `supervisor takeover --from user@old-host` on the new host. Add `--dry-run` for a
read-only preview. The source uses its SSH login shell's configuration and needs supervisor 0.5.33
or later. The command backs up local state to a unique timestamped sibling directory and replaces
`state.json`, `ci-ledger.json` and `hh-last.json`. Missing optional files remove stale local copies.
Both `schedule` and `schedules` are dropped. Retry an interrupted move from the same destination with its loop stop intact and the same SSH target. Stop switches and `policy-log.jsonl` stay local.
See [stop switches and recovery](../skills/supervisor-loop/references/stop-switch.md#moving-the-loop).
