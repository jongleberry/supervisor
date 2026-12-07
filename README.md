# supervisor

`supervisor` is a facilitator and unblocker for coding agents across GitHub repositories and owners. Work that has an owner goes to that owner; the supervisor picks up only work no one owns (unowned repositories and areas, items between owners) and clears agents blocked outside their lane. Its reports to the user are short, with blockers and decisions first. It provides a CLI for configuration validation and supervision workflows, an MCP server (`supervisor mcp`), JSON Schemas, and agent skills.

## Install

Requires Node.js >=24 and [pnpm](https://pnpm.io/).

```bash
pnpm add -g @jongleberry/supervisor
```

Run the global install outside any agent sandbox, as its own command: the sandbox's pnpm store is read-only.

Or build from source:

```bash
pnpm install
pnpm run build
```

Validate a configuration file:

```bash
supervisor config validate examples/config.example.json
```

Start the stdio MCP server (exposes `policy_check`, `pr_create`, `pr_update`, and `pr_validate`):

```bash
supervisor mcp
```

## Loop commands

The supervisor loop keeps its state, waits for events, and is stopped through these commands. All read the config from `$SUPERVISOR_CONFIG`, else `.supervisor.json` in the current directory, and need `stateDir` set. They call `gh`, and `wait` polls the `hook-harness` relay in-process.

- `supervisor state <subcommand>` is the only writer of `<stateDir>/state.json`. Each subcommand holds a lock for the whole read-modify-write, checks each top-level field that the write adds or changes against [schemas/state.json](schemas/state.json) (the field names and the exact shape of `schedule`), and replaces the file atomically; a write that breaks the schema exits 1 and saves nothing, while reads never check the file and an old invalid field that a write leaves alone does not block it. `supervisor state --help` lists the subcommands. `supervisor state merge-record --pr <owner>/<repo>#<N> --head <sha> --review <text> --always-human <text> [--classifiers <file>]` records each autonomous merge. It runs `supervisor policy check <owner>/<repo> <pr> --json` itself, in process, with the policy from the config only (no `--dir`, `--repo-dir`, `--input`, or check file), and refuses unless that check is of the pull request at that head and its next step is a merge. It and `supervisor state merge-stack` first refuse, with exit 1 and before any GitHub or pr-shepherd call, a repository that no scope covers or that every covering scope runs in `report` mode, since nothing merges outside an `enforce` scope; `supervisor state merge-records` lists the records by repository or rule.
- `supervisor state sp-plan --entry <owner>/<repo>:<path> [--entry ...] [--budget <n>]` prints the scheduled-prompt rotation for a sweep as JSON (`next`, `lap`, `window` with each prompt's target `lap` and `skip`, `after` (the entry after the window and its lap), and `select`), computed from the config `quota` and the state's `next`, `lap` (the lap `next` is on, stored by `sp-record --next-lap` and `sp-next --lap`) and `runs`. It writes nothing and takes no lock; the sweep skill calls it instead of working out the lap itself.
- `supervisor wait [--advance]` polls the hook-harness relay in-process over every owner in `scopes` (an older `eventWait.hookHarness` key in config is accepted and ignored) and returns only the events that need action: a JSON summary line, then one compact JSON line per event, with its repository as `owner/repo`. There is one cursor, `hookHarness.cursor`, and one seen list, `hookHarness.seen`; the full result goes to `<stateDir>/hh-last.json`. `--owner` is gone (exit 2). `supervisor wait --help` describes what returns. `SUPERVISOR_WAIT_INTERVAL` (a duration such as `2m`; default `15s`, invalid or zero exits 1) sets how often it polls: it bounds how late the loop sees an event, only batches events that arrive within one interval, and is the base that relay error backoff doubles from (capped at 5 minutes). It exits 3 while the stop switch is set, 4 (one line naming `supervisor state advance-hh`) when `hh-last.json` still holds events that were not advanced (skipped when the wait advances itself), and 1 on auth, configuration, cursor, or sustained relay errors. It also drops events already in `hookHarness.seen`. A state written by 0.3.0 kept both per owner: the first wait or `advance-hh` drops those entries and keeps their seen ids, the first wait starts 10 minutes before now (older events are not returned; the next sweep covers them), and old `hh-last.<owner>.json` files are ignored and can be deleted.
- `supervisor stop [--reason <text>]` sets the full stop switch, one file at `<stateDir>/stop` that records the time and the reason. While it is set, `supervisor wait`, `supervisor state sweep-start`, and `supervisor state merge-record` (and `merge-stack`) refuse with one line and exit 3, and the skills check the status before every tick, mutation, and merge. `supervisor stop --status` prints both switches and exits 3 when the full one is set; `supervisor resume` removes both. `supervisor stop --loop` sets a loop-only switch, a second file at `<stateDir>/stop-loop`, for a host that no longer runs the loop but whose agent sessions still check and record merge authority. It blocks only `supervisor wait`, `supervisor state sweep-start`, and the `stop` check of `supervisor preflight`; `merge-record`, `merge-stack`, and `stop --status` ignore it. The loop checks `supervisor stop --status --loop`, which exits 3 under either switch; `supervisor resume --loop` removes only the loop-only one. The `supervisor state` subcommands that only record facts keep working under either switch. `stop` and `resume` take no state lock, and `supervisor state sweep-start` rechecks the switches after it acquires the lock, so it may wait for the lock before it refuses.

`supervisor preflight [--json] [--enforce-scope <owner>...]` runs the checks a loop needs before it starts, in one command. Each is reported as `{name, ok, detail}`: `supervisor` (`supervisor --version`, at least `0.5.20`), `supervisor-release` (never fails: a `warning:` detail when npm has a newer release, read once with a short timeout and skipped with a note if the registry cannot be read), `config` (the file loads), `gh` (`gh auth status`, with the token scopes), `pr-shepherd` (`pr-shepherd --version`), `pr-shepherd-version` (never fails: a `warning:` detail when the `pr-shepherd` on `PATH` differs from the one bundled with supervisor, which `policy check` and `merge-record` read), `hook-harness` (the configured relay URL and token from `HOOK_HARNESS_URL`/`HOOK_HARNESS_TOKEN` or `hook-harness login`, requiring `https:` except for loopback), `stop` (not ok while the stop switch is set), and `labels` (`labels.followUp` (default `follow-up`), the configured `labels.needsHuman` and, when `scheduledPrompts` is configured, `labels.scheduledPrompt` (default `scheduled prompt`) exist in every repository selected by `enforce` scopes, plus any scope owner named with `--enforce-scope`; missing repository labels are reported as `ok` with detail `missing: ...` without making preflight exit 1, and labels are never created automatically). `hook-harness` is reported ok with the detail `not configured` when the config file does not set `eventWait`, and `labels` is reported ok with `skipped: no scopes in enforce mode` when every scope is in `report` mode and no `--enforce-scope` is passed. When the config does not load, `supervisor`, `gh`, and `pr-shepherd` still run. Each detail is one line. It prints one line per check, or one `{ok, checks}` object with `--json`, and exits 0 only when every check is ok.

`supervisor pr list <owner>/<repo> [--json]` lists open pull requests in `<owner>/<repo>` whose description holds a supervisor provenance section (opened by `<!-- supervisor:provenance v1 -->`), paginating pull requests through the GitHub GraphQL API. A pull request opened before provenance moved into the description still counts when its author posted a provenance comment (a comment whose first line is that marker); that fallback paginates comments too. Phase B and the default `supervisor-triage-prs` scope use it to select their queue.

`supervisor repos [--owner <owner>] [--json]` prints the repositories the configuration selects (each scope's `kind`, `repos`, `excludeForks` and `excludedRepos` applied, archived and disabled ones dropped), using the same listing code as `supervisor preflight` and `supervisor wait`, so a user scope whose owner is the signed-in user includes private repositories. It prints one `<owner>/<repo>` per line, or with `--json` one `{repositories, scopes}` object. `supervisor repos --check <owner>/<repo>` reads that repository live and exits 1, naming it, when it is archived or disabled; the sweep runs it right before it sends a worker or merges, and `supervisor state merge-record`, `merge-stack` and `supervisor policy check` refuse an archived repository (a blocker, so the next step is to escalate).

`supervisor pr ownership <owner>/<repo> --sessions <file> [--apply-taxonomy --pr <N>...] [--json]` reads every open pull request live and reports, with no stored state, the ones whose provenance section names a session missing from the live session list (`stale`), the ones with no usable provenance (`unowned`: no section in the description and no older author provenance comment names an owner; never a guessed owner), and the ones whose milestone or open projects differ from those of the issues they close (`drift`). The CLI cannot call `ListAgents`, so the agent writes the live session ids from `herdr agent list` (with `--machine <label>` for other machines) and `ListAgents` to the file; see the sweep skill. Only `--apply-taxonomy --pr <N>` writes to GitHub, and only to the named pull requests, adding a missing milestone and missing open projects.

`supervisor pr audit <owner>/<repo> <pr> [--json]` reads one pull request live from GitHub and prints, without writing anything, the open issues its removals (deleted files, exports, App Router routes, package scripts) may supersede, the open milestone it is completing when only a few siblings remain (`prAudit.remainingIssueLimit`), and the projects it nearly completes (advisory). It exits 0 with its findings and 1 only when GitHub cannot be read. The MCP tools `pr_update` and `pr_validate` (given `pr`) fail on the first two; see [skills/supervisor-pr/SKILL.md](skills/supervisor-pr/SKILL.md).

`supervisor git-locks [--remove-safe] [--json]` lists the top-level `.git/*.lock` files of each scope's `<checkoutRoot>/<name>` checkouts. A lock is removable only when no git process has its working directory in that checkout (a process in a worktree nested in it does not count), none of your own processes holds the lock file open, and the lock is old enough (0 bytes: at least 60 seconds; non-empty: at least 10 minutes). Any error while inspecting processes counts as in use. `--remove-safe` deletes only removable locks, and never in a checkout that a `report`-mode scope selects; each entry reports `repo`, `path`, `size`, `mtime`, `mode` (octal, such as `"0644"`), `ageSeconds`, `gitProcess`, `removable`, and `removed`. Run it as a whole command line so it sees the host filesystem, not the Claude Code sandbox's `.git/config.lock` mount point.

`supervisor auth check <owner>/<repo> <login> [--json]` checks live whether `<login>` may run comment commands (`/shepherd`, `/plan`, `/fix`) on `<owner>/<repo>` by reading `GET /repos/<owner>/<repo>/collaborators/<login>/permission` through `gh api`. It allows only non-bot `User` accounts with push access or higher (`write`, `maintain`, or `admin`), exits 0 when allowed and 1 when denied or on any API error (failing closed), reads no configuration file, and stores nothing in state.

## Policy commands

What may merge without a person is written in a [merge policy](docs/merge-policy.md). Two commands read it:

- `supervisor policy explain <dir> [path]` lists the policy files under `<dir>`, or the rules that decide one path.
- `supervisor policy check <owner>/<repo> <pr> [--dir <dir>] [--supervisor-policy] [--repo-dir <checkout>] [--json]` reads one pull request from GitHub through `gh api` and evaluates it: its current head, changed files, authors, and approvals of that head (and team membership and repository write access, only when the policy names a team or the supervisor-only people-list item `writers`). When `--dir` is omitted, it resolves `mergeAuthority.policy` against the config file's real path as the supervisor policy and—unless `--repo-dir` is passed—`<checkoutRoot>/<repo>` from the matching scope when present; passing `--dir` explicitly skips resolving the policy directory and checkout from the config (though the config's `mergeAuthority.requiredAlwaysHuman` floor still applies when `--supervisor-policy` or `--repo-dir` is given, and `mergeAuthority.shadowRules` always applies), and explicit values win. It then asks pr-shepherd, read-only, whether it would merge the head; the merge is held unless it would. It prints the rules that apply, the verdict, the seats and who fills them, pr-shepherd's action, and the next step: merge, request a review (also when only a bot's seat is unmet), escalate to a person, run pr-shepherd when the policy allows the merge but the head is not ready, or `shadow` (exit 1, nothing merges) when only a rule listed in `mergeAuthority.shadowRules` would let it merge. pr-shepherd reads its config from `--repo-dir`, else the configured checkout when `--dir` was omitted, else the current directory. It exits 0 only when the next step is a merge, 1 when it is not, and 2 when the pull request, the config, or the policy could not be read whole.
  - Besides the policy, it reads the pull request's diff and runs the two diff checks below. Each hit that is proved bad becomes a blocker, so the next step is to escalate whatever the policy says. A new timeout with a readable value and nothing earlier to compare is `uncertain` instead: the check asks the built-in `supervisor/timeout-hit` classifier about that one hit (`collect_classifiers`), and only a `no` clears it; a diff GitHub will not return whole is a blocker too.
  - `--print-input` prints the collected input as JSON and evaluates nothing.
  - `--fields <names>` prints only the named fields as JSON (`nextStep.action,blockers`); `policy classify-prepare` takes it too. An unknown option or field is a one-line error.
  - `supervisor policy classify-answer --out <dir> --name <classifier> --reply-file <file>` reads one classifier reply from a file inside `<dir>` (the reply is never put in a shell command), checks it against the outputs its definition allows, and writes the same bytes to the manifest's answer path only when it is allowed; a refused reply, or a file outside `<dir>`, exits 1 and writes no answer. `classify-collect` still checks every answer.
  - `--classifiers <json>` gives classifier results, which the command cannot collect. Without it, a rule that waits on a classifier stays undecided.
  - `supervisor policy check [--dir <dir>] --input <json>` evaluates a written input file instead, for dry runs and the eval. It reads nothing from pr-shepherd.

`supervisor diff-check <owner>/<repo> <pr> [--check always-human|tradeoff] [--json]` (or `--diff <file>` for a unified diff on disk) reads the diff with `gh api`, read-only, and prints each hit with its file and line and its answer (`escalate` or `uncertain`). `always-human` matches path rules (CI workflows, release, signing and key material, secrets files, migrations, payments, privacy, policy and classifier files, `AGENTS.md` and `CLAUDE.md`) and content rules (workflow `permissions` and `pull_request_target`, secrets, locks and isolation levels, irreversible deletes). A workflow edit that only moves existing actions to other SHA-pinned refs is not a hit. `tradeoff` flags a flake fix that adds a retry or a skip, serialises a suite or raises a timeout, in test, test-runner, CI and `package.json` files. It exits 0 with no hits, 1 with hits, and 2 when the diff cannot be read.

## Development

```bash
pnpm run format        # format files with oxfmt
pnpm run format:check  # check formatting
pnpm run lint          # lint with oxlint
pnpm run typecheck     # typecheck with TypeScript
pnpm run test          # run unit tests
pnpm run test:coverage # run tests with 100% coverage enforcement
pnpm run build         # compile TypeScript to dist/
pnpm run pack:check    # verify pnpm pack --dry-run file list
```

## Release

A release is one run: Actions, Release, Run workflow, started from `main` (a run on any other branch fails at once), with a `bump` choice (patch, minor or major). The workflow checks `main`, bumps `package.json`, commits `Release vX.Y.Z`, tags it, pushes both with the release App token, publishes that commit to npm via OIDC, waits for the tarball to serve, then creates the GitHub release with generated notes. Do not bump `version` by hand. If `main` moves during the run, the push fails as a non-fast-forward, so start a new run. A failed publish is fixed with "Re-run failed jobs" on the same run, not by starting a new run, which would bump again. `MIN_CLI_VERSION` in `src/cli/version.ts` and the skills' "or newer" lines are separate: raise them by hand in a PR only when the skills need a newer CLI.
