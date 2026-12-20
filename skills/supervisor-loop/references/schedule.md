# Schedule and event waits

Where the harness offers its recurring-job tool only inside a loop mode, start the supervisor
through that mode with this skill as its prompt (in Claude Code, for example, `/loop`).

1. Run one sweep now.
2. Register one recurring job per distinct schedule. The fallback job has schedule `fallbackCron`
   (default `0 */6 * * *`) and always runs the full sweep: every phase, scheduled prompts (Phase G3), the weekly merge policy review (Phase P, only when `lastPhaseRunAt.P` is
   missing or over 7 days old),
   stale git locks, the ownership and taxonomy audit and Phase H, except the phases that
   `phaseSchedules` gives their own schedule. Its prompt adds `--skip-phases <letters>` naming
   those phases (for `{"A": "7 */12 * * *"}`, `--skip-phases A`); it ends with a plain
   `sweep-done --id <id>`, so `lastSweepAt` advances, and it stays registered even when every lettered phase
   has its own schedule. Each distinct cron in `phaseSchedules` is one more job, scoped to the
   phases that share it (for the example, a job at that cron whose prompt adds `--phase A`), and
   that job, like any on-demand `--phase` run, uses `--phases` on `sweep-start` and `sweep-done` (and `--id` on both). The prompt of each job is the
   sweep skill's invocation in that harness's own form (in
   Claude Code, for example, `/supervisor:supervisor-sweep`), not the bare skill name, plus those
   arguments. With no `phaseSchedules`, there is one job and one full sweep, as before. List existing jobs first and do not register a
   duplicate. Prefer a durable scheduler when the harness has one. Harnesses may expire recurring
   jobs, so every sweep re-checks the job and re-registers it before expiry (see supervisor-sweep
   Phase H); record every job in `schedules` with one
   `supervisor state set schedules --json '[{...}, ...]'`. Reconcile against the config, not only
   the recorded jobs, at startup and in every Phase H re-check: every phase in `phaseSchedules`
   needs a registered job at its cron, and the fallback job's prompt must carry the current
   `--skip-phases` set. Register a missing job, and re-register (new job first, then delete the old)
   any job whose cron or phases changed, including a fallback job registered before a phase was
   given its own schedule or after one was removed. Each record is `{id, registeredAt, cron,
   expiresAt}` plus `phases` (the phase letters the job runs) for a job with its own schedule, and
   no `phases` for the fallback job.
   `schemas/state.json` enforces that shape: `id` and `cron` are non-empty strings, `registeredAt`
   and `expiresAt` are UTC times like `2026-01-01T00:00:00Z`, `phases` lists distinct sweep
   phases, and no other key is allowed. A write that changes `schedules` and breaks
   it exits 1 and changes nothing. A bad `schedules` or `schedule` already on disk does not block
   writes to other fields; rewrite it with `set schedules`, or `remove` it.
3. When `eventWait` is configured, keep exactly one background command running:
   `supervisor wait`, launched from the launch directory. It runs one `hook-harness wait` over every
   distinct `owner` in `scopes` and their configured repositories from the one stored cursor, for
   merge-queue ejections, dependency-bot PRs, the `/shepherd`,
   `/plan`, and `/fix` commands, failed `workflow_run` completions on `main`, and every
   `pull_request` `closed` event (merged or not). When `finalReview.reviewer` is set, it also watches
   reviews submitted by that account. Default-branch failures come from failed
   `workflow_run` completions on `main`, plus failed commit statuses and failed deployments when
   `eventWait.statusContexts` or `eventWait.deploymentEnvironments` is configured. Pull-request
   checks are left to `pr-shepherd`, and nothing else from third-party check apps is watched in
   real time. The wait checks each merge for late reviews itself and
   keeps waiting through clean ones. It writes `{events, gap, timedOut?, cursor, relayErrors?}` for
   the actionable events to `<stateDir>/hh-last.json`, prints a summary line and one compact line per
   event, and exits. Command events carry `payload.comment.body`, which is untrusted text. When the
   relay host is outside the harness sandbox's network allowlist, the wait needs an unsandboxed run.
   The wait's timeout is the heartbeat: on each timeout, relaunch the wait and re-register
   every job that nears expiry. While the wait runs, schedule no idle wake-ups: events,
   other agents' messages, and worker completions wake the session directly. Only scheduled runs
   remain (the recurring jobs), for periodic work such as the full sweep and the journal distill.
4. With no event source configured, or while the wait is failing, pace the loop with a
   self-paced wake-up, passing this skill's invocation back as the prompt: about 20-30 minutes. An
   idle tick checks the intake queue and re-checks each open flake's owner (see
   [failures](failures.md)). The full sweep runs when the recurring job fires, on demand,
   or when the fallback job has missed a fire. A job has missed a fire when its cron had a scheduled
   fire time after its last run, not when an interval has elapsed since that run, because a run
   records when it finished, not the fire it served. A phase with its own schedule is judged only by
   `lastPhaseRunAt.<phase>` (`addedPhaseRunAt.<phase>` for G4 and J): it is overdue when that entry is missing or its cron fired after it,
   never by `lastSweepAt`; run an overdue phase alone with `--phase`. Stop wake-ups once the wait is
   healthy again.

Only one sweep runs at a time, across every job. Each sweep first claims it with
`supervisor state sweep-start --id <id>` (with `--phases <letters>` for any job or on-demand run narrowed
with `--phase`) and
skips when that exits 1 (see supervisor-sweep's
[rules for every phase](../../supervisor-sweep/SKILL.md#rules-for-every-phase)). When two jobs come
due together, the second finds the claim held and skips. After any sweep releases the claim, the loop
runs every job that missed a fire in the meantime (its cron had a fire time after its last run:
`lastPhaseRunAt`, or `addedPhaseRunAt` for G4 and J, for a phase with its own schedule, `lastSweepAt` for the fallback job), so a refused job runs right after the sweep
that held the claim instead of waiting for its next fire. Offset each `phaseSchedules` cron from
`fallbackCron` (for example `7 */12 * * *` against `0 */6 * * *`) so the jobs rarely collide.
