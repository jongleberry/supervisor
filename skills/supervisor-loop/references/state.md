# State fields

`state.json` holds these fields and no others (`supervisor state` creates the
file on its first write, and checks every field a write adds or changes against `schemas/state.json`):

- `lastSweepAt`
- `reviewedComments` per `<owner>/<repo>` (late-review comment ids already harvested)
- `lateReview.<owner>/<repo>` with `scannedThrough` and `activityThrough` (older state may also hold an unused `fullScanAt`; see
  supervisor-sweep [Phase F](../../supervisor-sweep/SKILL.md#phase-f---missed-code-reviews))
- `commandsThrough` (the `since` for supervisor-sweep Phase G2's command-comment scan)
- `promotedThrough.<owner>/<repo>` (where supervisor-sweep Phase G4's next promote listing starts, per repository;
  needs CLI 0.5.27)
- `promotedRecent.<owner>/<repo>` (the PRs Phase G4 already promoted in its cursor's overlap, by
  number with their `closedAt`; written with the cursor by `supervisor state promote-record`;
  needs CLI 0.5.27)
- `schedules` (one `{id, registeredAt, cron, expiresAt, phases?}` per recurring job; a record
  without `phases` is the fallback job; its presence marks a standing loop, and only a standing
  loop's sweep maintains the jobs). An older state file's single `schedule` object
  (`{id, registeredAt, cron, expiresAt}`) is still valid and is treated as the fallback job's
  record until the next `set schedules` replaces it (then `remove schedule`)
- `lastPhaseRunAt` (phase letter to the time that phase's own scheduled run last finished; for a
  phase with its own schedule this is the only baseline: a missing entry means the phase is
  overdue, and `lastSweepAt` is never used for it)
- `addedPhaseRunAt` (the same for a phase added after CLI 0.5.26, which is G4 or J; kept apart so a
  host rolled back to 0.5.26 can still write `lastPhaseRunAt`; needs CLI 0.5.27)
- `escalations` (key to first-notified time, used for dedupe)
- `failureJournal` (supervisor-sweep [Phase J](../../supervisor-sweep/references/failure-journal.md)'s
  handled failure groups, by group key, each `{outcome, at, triedAt?, errors?}`; needs CLI 0.5.29)
- `hookHarness` (`cursor`, one for every owner, and recently `seen` event ids; nothing records
  per-event progress)
- `handledFailures` (default-branch run ids already diagnosed, and the fix PR or issue each got)
  - `handledFailures.heldDependencyUpdates` (the PR head or update target judged to need significant work, per
    [dependency hold](../../supervisor-sweep/references/dependency-holds.md))
- `missRateReports` per `<owner>/<repo>` (the weekly miss-rate report cursor: `through` and any
  `pending` period; see
  [Feedback loops](default-branch-failures.md#feedback-loops))
- `intake` (queued agent reports)
- `scheduledPrompts` (`next` rotation position, and a bounded `runs` history)
- `delegations` and `routed` (where items were sent)
- `watches` (merge watches), `quietMerges` (clean merges the wait handled), and
  `pendingUpdateChecks` (repositories awaiting a dependency update check)
- `mergeRecords` (see [one merge chain](../../supervisor-merge-check/SKILL.md#one-merge-chain))
- `pendingMoves` (a merge queue move between its dequeue and its confirmed re-enqueue, per
  `<owner>/<repo>#<N>`; see [Merge queue order](queue-and-stacks.md#merge-queue-order))
