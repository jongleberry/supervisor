# Phase F - Missed code reviews

Phase F is incremental. The state file keeps, per repository, `lateReview.<owner>/<repo>` with:

- `scannedThrough` (ISO time): only PRs merged after it get a full scan;
- `activityThrough` (ISO time): the `since` for the review-activity signal in step 2, advanced only
  after that step succeeds, falling back to `scannedThrough`;
- `fullScanAt`: the time of the last full window rescan.

## Harvest

The harvest is GraphQL-first. A mechanical-tier subagent per owner loops over that owner's
repositories in two passes. The listing pass runs first and is cheap: one query per page of 50
merged PRs, ordered by update time (GraphQL cannot order by `mergedAt`), fetching only `number`,
`mergedAt`, and `updatedAt`, and it stops when a PR's `updatedAt` is older than the window. Then sort the listed PRs
by `mergedAt`, oldest first. The fetch pass reads each PR in that order: `reviewThreads`
(`isResolved`, `comments` with `createdAt` and author) and `reviews`. Do not use REST per-PR calls
for the scan. The page sizes are starting values. When a PR's `reviewThreads` or `reviews`, or a
thread's `comments`, has `hasNextPage`, follow it with a per-PR query until it is exhausted. The
filter needs only a thread's root comment and its last comment, so fetch `comments` as `first: 1`
plus `last: 1` instead of paging. An owner-wide search that returns 1000 results (the search cap) is
truncated: split it per repository or into narrower date ranges and rerun.

### Rate-limit window

A first scan or a backstop rescan can be bigger than one GraphQL rate-limit window. The harvest
spreads it over several sweeps instead of waiting:

- Run the fetch pass oldest `mergedAt` first, and run scan part 1 (new merges) before parts 2 and 3
  so new merges get the budget first. Part 1 resumes with the PRs merged after `scannedThrough`
  (all of them on a first scan, where it is unset). A PR tied with the first unharvested one stays
  selectable because the cursor stops strictly before it, and `reviewedComments` dedupes any
  candidates seen again. Do not skip a PR as already harvested: the
  listing pass cannot see new review activity, and a PR with no candidates leaves no record.
- Parts 2 and 3 always start at the window start, never at `scannedThrough`. If either stops at the
  rate limit, leave `activityThrough` and `fullScanAt` unadvanced so the next sweep retries it from
  the window start; never set `fullScanAt` after an incomplete rescan, and a stop in part 2 or 3
  never moves `scannedThrough`. Known limit: a backstop bigger than one rate-limit window keeps
  retrying, and the summary reports it each sweep.
- If the listing pass itself hits the limit, stop and advance nothing, except seed an unset
  `scannedThrough` to that sweep's window start as part 1 says.
- Add `rateLimit { remaining resetAt }` to every query. Stop that owner's harvest before the
  remaining budget runs out, or as soon as GraphQL returns `RATE_LIMITED`. Never sleep until
  `resetAt`, never retry in a loop, and add no REST fallback. The general 403 wait-and-retry in
  [Rules for every phase](../SKILL.md#rules-for-every-phase) does not apply to the harvest.
- A rate-limit stop is not a failure of the phase. Handle what was harvested, then advance
  `scannedThrough` only as in [Verify and file](#verify-and-file) below, and leave
  `activityThrough` and `fullScanAt` unadvanced for that owner's repositories.
- Report "harvest stopped at rate limit" with the count of PRs left, per owner, in the summary.

The scan has three parts:

1. **New merges:** fully scan every PR merged after `scannedThrough`. Start the scan window at
   `scannedThrough` whenever it is set and older than `lateReviewDays` (default the last 14 days),
   otherwise at the `lateReviewDays` window start. `scannedThrough` lags only when work was held
   back by `sweepCap.issues` (see [Per-sweep cap](../SKILL.md#rules-for-every-phase)), blocked by a
   missing follow-up label, or cut short by the rate limit, so the lag itself is the signal and
   held-back work never expires. When `scannedThrough` is unset and the sweep does not fully harvest
   the repository's window (a label skip, a cap hold, or a rate-limit stop before any PR is fully
   harvested), set `scannedThrough` to that sweep's `lateReviewDays` window start (for a label skip,
   `supervisor state set lateReview <owner>/<repo> scannedThrough --json '"<ISO time>"'`) so the
   lagging cursor carries it forward.
2. **Active older merges:** PRs merged earlier but still in the window are rescanned only when they
   have new review activity since `activityThrough` (falling back to `scannedThrough` when unset).
   Never use `lastSweepAt`: it advances even when Phase F is skipped or fails, so activity in that
   gap would be missed. The same GraphQL page carries the signal: a thread comment or review newer
   than the cursor, which also catches a review with only a body. A failed query fails step 2, so
   `activityThrough` stays put.
3. **Backstop:** when `fullScanAt` is unset or older than `fullRescanDays` (default 7), rescan every
   PR in the window as before.

"Unresolved at merge" cannot be read from the API. Scan for threads unresolved now, plus comments or
non-empty review bodies created after `mergedAt`, that are not yet in the state file's
`reviewedComments`.

## Noise filter

Apply this before any verification. Drop:

- a review body that only states an approve verdict;
- a bot summary, walkthrough, "analysis", or tool-output comment, and a reply that withdraws a
  finding;
- a thread whose last comment is the PR author's (or the shepherd's) answer followed by resolution;
- an unresolved review-bot thread whose last comment is the PR author's or the shepherd's reply that
  addresses the finding (says it was fixed, or declines it with a reason): the bot never answered, so
  it was answered and only left unresolved. Keep it when the reply defers or promises later work. A
  person's thread in the same state is kept.

A review bot's thread that states a finding counts like a person's. Judge a thread by its root comment: a new reply inside an already-harvested thread is not a new
finding.

## Verify and file

Process candidates in chronological `mergedAt` order (oldest merged PR first) up to the sweep's
remaining `sweepCap.issues` budget (see
[Per-sweep cap](../SKILL.md#rules-for-every-phase)). Once `sweepCap.issues` new issues have been
filed in this sweep, stop verifying and filing the remaining candidates, leave them for the next
sweep, and report the held-back count in the summary.

An implementation-tier subagent verifies each comment against the default branch read through the
API (or a freshly fetched temporary worktree), never a local checkout's possibly stale ref, and drops
anything already addressed, non-actionable, or a duplicate of an open issue. File one issue per root
cause through the `github-issue` skill, linking the PR and comment with a non-closing, fully
qualified reference. The issue carries the exact existing `labels.followUp` label (default `follow-up`). Preflight's
`labels` check reports repositories missing it (`missing: <owner>/<repo> (<label>)`); skip those
repositories up front, harvest and file nothing there, leave their comments unreviewed and their
cursors unadvanced, and list them in the summary. Re-fetch the filed issue and verify
the label and link. When labeling or linking is unavailable or unauthorized, report the blocker
instead of filing it unlabeled. Add a harvested comment id to `reviewedComments`
(`supervisor state reviewed --file <ids file>`, a `{"<owner>/<repo>": [ids]}` file) only once it is
dropped or its issue's label and link are verified; leave a blocked or held-back comment out so a
later sweep retries it. While any comment of a repository is left blocked, advance neither
`activityThrough` nor `scannedThrough` for it in that sweep. A comment posted days after merge is
still found.

Prune `reviewedComments` after a successful scan. The state keeps `{id, harvestedAt}` per
repository, not the creation time, and a comment is harvested only after its PR merged. Because
`supervisor state reviewed --prune-before <ISO time>` applies one cutoff across all repositories,
pass the earliest active scan-window start across every repository (the earliest of each
repository's `scannedThrough` and its `lateReviewDays` window start), never a single repository's
narrower window start, so no other repository's lagging window loses its recorded comment ids. It drops entries older
than that cutoff under the state lock, alone or together with `--file`.

Advance `scannedThrough` to the newest `mergedAt` scanned (or the sweep start) only after the scan
succeeds (a seeded cursor is only ever replaced by a later one, never moved backward) and every candidate for that repository was handled. When `sweepCap.issues` held back
candidates for a repository, advance `scannedThrough` only up to the `mergedAt` of the last PR
whose candidates were all handled and whose `mergedAt` is strictly earlier than the first PR with
held-back candidates (a PR that shares that timestamp must stay selectable; leave it unadvanced
when no complete prefix finished), and leave both `activityThrough` and `fullScanAt` unadvanced for
that repository so the next sweep picks up the remaining candidates.
A harvest that stopped at the rate limit follows the same rule: advance `scannedThrough` only
through the last fully harvested `mergedAt` that is strictly earlier than the first PR left
unharvested (a PR that shares that timestamp stays selectable), or leave it unadvanced when no
complete prefix finished, and leave `activityThrough` and `fullScanAt` unadvanced. The next sweep
resumes from that cursor, and held-back work never expires there either. If a `gh search prs` stands in
for the GraphQL listing, it has no `mergedAt` field (for a merged PR `closedAt` equals the merge
time) and takes dates, not times, so filter by exact time after fetching; a `--limit 1000` search
is ten search-API calls, so batch it.
Advance `activityThrough` to the sweep start only after step 2 succeeds with no held-back
candidates, and set `fullScanAt` after a full rescan with no held-back candidates. Pass each key as
its own argument, because a repository name can contain a dot:
`supervisor state set lateReview <owner>/<repo> scannedThrough --json '"<ISO time>"'`.

The supervisor loop also runs this scan for one PR as soon as a wait reports it merged (see
[handling a wait result](../../supervisor-loop/references/events.md#per-event)). That per-PR check
advances no cursor, so everything above still applies, and `reviewedComments` dedupes between the
two.

In a `report` repository nothing is filed, so record no `reviewedComments` and advance no cursor
above: a later switch to `enforce` must still file what the scan found. Run the harvest and the
noise filter there and report candidate counts per repository, but verify only a sample: at most 5
candidates per owner, newest first, labeled as a sample in the summary.
