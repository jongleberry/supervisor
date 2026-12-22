# Phase F - Missed code reviews

Phase F is incremental: it reads only PRs with activity since its cursors, and never rescans the whole
window. The state file keeps, per repository, `lateReview.<owner>/<repo>` with:

- `scannedThrough` (ISO time): PRs merged after it are new merges;
- `activityThrough` (ISO time): older merges are read again only when updated after it, less the
  10-minute overlap below. It advances only after a complete scan, and falls back to `scannedThrough`.

State written by an older version may also hold `fullScanAt`. Ignore it, and do not write it.

## Harvest

A mechanical-tier subagent per owner scans that owner's repositories one at a time. For each
repository, take `since`: the older of the two cursors, minus 10 minutes. GitHub does not always move a
PR's update time for a second comment posted seconds after the first, and the overlap covers that;
`reviewedComments` dedupes what is seen twice. Known gap: reopening a thread on a merged PR
changes no time GitHub reports, so it is found only when the PR has other new activity.

1. **List the active PRs and their threads** (GraphQL). Page through merged PRs, 50 at a time, newest
   update first, and stop at the first PR whose `updatedAt` is older than `since`. Ask for thread ids
   and nothing inside a thread: nested comments make one page cost about 40 times as much.

   ```graphql
   query ($owner: String!, $name: String!, $cursor: String) {
     rateLimit {
       cost
       remaining
       resetAt
     }
     repository(owner: $owner, name: $name) {
       pullRequests(
         first: 50
         after: $cursor
         states: MERGED
         orderBy: { field: UPDATED_AT, direction: DESC }
       ) {
         pageInfo {
           hasNextPage
           endCursor
         }
         nodes {
           number
           mergedAt
           updatedAt
           author {
             login
           }
           reviewThreads(first: 100) {
             pageInfo {
               hasNextPage
               endCursor
             }
             nodes {
               id
               isResolved
             }
           }
         }
       }
     }
   }
   ```

   When a PR's `reviewThreads` has `hasNextPage`, follow it with a per-PR query until it is
   exhausted. Drop a PR merged before the window start (below).

2. **Read the unresolved threads** (GraphQL). Pass their ids, up to 50 at a time, to
   `nodes(ids: [...])` and ask for `comments(first: 1)` and `comments(last: 1)` of each: the root
   comment and the last one are all the filter needs. Ask for `databaseId`, `createdAt`, `author`
   and `body`. When no thread is unresolved, make no call.
3. **Read new review comments** (REST), in one paginated list for the repository:
   `gh api --paginate "repos/<owner>/<repo>/pulls/comments?since=<since>&per_page=100"`. Its `since`
   is about updates, so keep only a comment on a PR from step 1 that was created after that PR's
   `mergedAt`. This finds comments in threads that are already resolved. When a kept
   comment has `in_reply_to_id`, read that root with
   `gh api repos/<owner>/<repo>/pulls/comments/<in_reply_to_id>` and judge the reply with it, as for
   an unresolved thread.
4. **Read review bodies** (REST). Step 3 does not return them. For each PR from step 1, read
   `gh api --paginate "repos/<owner>/<repo>/pulls/<N>/reviews?per_page=100"` and keep a review with a
   non-empty body submitted after `mergedAt`.

A comment found by both step 2 and step 3 is one candidate: `databaseId` in GraphQL is the `id` in
REST. Record that number in `reviewedComments`.

### Which PRs

1. **New merges:** every PR merged after `scannedThrough`. Start the scan window at
   `scannedThrough` whenever it is set and older than `lateReviewDays` (default the last 14 days),
   otherwise at the `lateReviewDays` window start. `scannedThrough` lags only when work was held
   back by `sweepCap.issues` (see [Per-sweep cap](../SKILL.md#rules-for-every-phase)), blocked by a
   missing follow-up label, or cut short by the rate limit, so the lag itself is the signal and
   held-back work never expires. When `scannedThrough` is unset and the sweep does not fully harvest
   the repository's window (a label skip, a cap hold, or a rate-limit stop before any PR is fully
   harvested), set `scannedThrough` to that sweep's `lateReviewDays` window start (for a label skip,
   `supervisor state set lateReview <owner>/<repo> scannedThrough --json '"<ISO time>"'`) so the
   lagging cursor carries it forward. On a first scan, `since` is the window start.
2. **Active older merges:** PRs merged earlier but still in the window, updated after
   `since` (so the overlap counts). Never use `lastSweepAt`: it advances even when Phase F is
   skipped or fails, so activity in that gap would be missed. A failed call leaves `activityThrough` where it is.

### Rate-limit window

The GraphQL limit is shared by every agent on the account, and running out blocks their `gh pr` and
`gh issue` commands too.

- Read `rateLimit` from the query's own answer, not `gh api rate_limit`. Either can report points
  left when the next query is refused, so a `RATE_LIMITED` answer always wins over the number.
- Stop that owner's harvest before the remaining budget runs out, or as soon as GraphQL returns
  `RATE_LIMITED`. Never sleep until `resetAt`, never retry in a loop, and read no threads over REST
  instead. The general 403 wait-and-retry in
  [Rules for every phase](../SKILL.md#rules-for-every-phase) does not apply to the GraphQL calls.
- Read the PRs of steps 2 and 4 oldest `mergedAt` first, new merges before active older ones, so a
  stop leaves a complete prefix.
- A stop during step 1 advances nothing, except to seed an unset `scannedThrough` as above.
- A rate-limit stop is not a failure of the phase. Handle what was harvested, then advance
  `scannedThrough` only as in [Verify and file](#verify-and-file) below, and leave
  `activityThrough` unadvanced for that owner's repositories. A stop while reading active older
  merges never moves `scannedThrough`.
- Report "harvest stopped at rate limit" with the count of PRs left, per owner, in the summary.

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
when no complete prefix finished), and leave `activityThrough` unadvanced for
that repository so the next sweep picks up the remaining candidates.
A harvest that stopped at the rate limit follows the same rule: advance `scannedThrough` only
through the last fully harvested `mergedAt` that is strictly earlier than the first PR left
unharvested (a PR that shares that timestamp stays selectable), or leave it unadvanced when no
complete prefix finished, and leave `activityThrough` unadvanced. The next sweep
resumes from that cursor, and held-back work never expires there either.
Advance `activityThrough` to the sweep start only after the whole scan succeeds with no held-back
candidates. Pass each key as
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
