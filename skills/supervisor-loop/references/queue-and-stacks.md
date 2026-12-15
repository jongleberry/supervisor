# Merge queues and stacks

Step numbers for merge authority and confirmation refer to [Ready and merge](ready-and-merge.md).

## Merge queue order

Who may change the GitHub merge queue:

- **An agent dequeues only its own conflicting PR.** An agent shepherding its own PR, through
  `pr-shepherd`, may take that PR out of the queue when it has a merge conflict. The PR cannot
  merge anyway, so removing it disturbs nothing.
- **Everything else on the queue is the supervisor's.** Only one supervisor runs per org at a time,
  and it alone may reorder the queue: jump a PR to the front (GitHub's enqueue with jump, for
  example GraphQL `enqueuePullRequest(jump: true)`), or reorder by dequeuing a PR and re-enqueuing
  it at once at its new position. The supervisor never dequeues a PR just to remove it, so other
  agents do not find one missing, bar the failure under Recovery. Another agent that wants the
  queue reordered asks the supervisor and does not do it itself.
  - **Jump on a queued PR:** GitHub refuses `enqueuePullRequest(jump: true)` on a PR already in the
    queue ("Pull request is already in the queue"), so the jump is a dequeue plus an immediate
    re-enqueue with `jump: true` and `expectedHeadOid`.
  - **Only a queued PR, at the same head.** The supervisor re-enqueues only a PR that was already
    queued, with `expectedHeadOid` set to its head, so the move restores an enqueue that was
    already authorized. It never uses a move to enqueue a PR that was not queued.
  - **Stop checks:** run `supervisor stop --status` before the dequeue and again before every
    re-enqueue attempt, the one retry included. When a check exits non-zero, make no re-enqueue
    attempt.
  - **Pending-move record:** the supervisor's dequeue shows on the PR's timeline as a removal by
    the same login a person or another agent uses, and a person's removal is the owner's to
    handle, so nothing live tells an interrupted move from an ordinary removal. Keep one record per
    PR in `pendingMoves`, key `<owner>/<repo>#<N>`, value `{head, at, step, jump?}` (`head` the full
    SHA; `jump` true when the move jumps the PR to the front; `at` a whole-second UTC time like `2026-01-01T00:00:00Z`, the form of an event's `createdAt`; `step` `dequeue` or `enqueue`). It is
    intent only, never the source of truth: the live PR is, and the record never authorizes an
    enqueue on its own.
    1. After the first stop check, before the dequeue, write
       `supervisor state set pendingMoves '<owner>/<repo>#<N>' --json
       '{"head":"<sha>","at":"<now, whole seconds>","step":"dequeue","jump":<true|false>}'`. When the write fails, do not dequeue. Run `supervisor stop --status` again after the write, immediately before the dequeue; when it exits non-zero, do not dequeue.
    2. After the dequeue succeeds, read the PR's merge-queue events. When exactly one removal is at
       or after step 1's `at`, rewrite the record with `"step":"enqueue"` and `at` set to that
       removal's `createdAt`, the supervisor's own dequeue. When there are more (another actor
       queued and removed the PR in between), or none is visible yet, attribution is uncertain: leave the
       record at `dequeue` and do not re-enqueue (see the `dequeue` step below).
    3. After a re-enqueue is confirmed, for a jump (`jump: true`) tell the PR's owner it
       succeeded **before** clearing the record. This is the owner notice for a flake fix,
       including when a retry, startup or later sweep completes the jump. Still report resumed
       moves in the sweep summary. Then clear the record with
       `supervisor state remove pendingMoves '<owner>/<repo>#<N>'`. The enqueue mutation's own
       response confirms it: select `mergeQueueEntry { id state headCommit { oid } }` in the
       mutation, and a returned entry at that head (its `headCommit` oid, state queued) is enough.
       An entry that comes back without those fields is not confirmation. A read of the queue right after may still lag, so do not hold the record
       for it.
  - **Reconcile before acting:** every read of a record (the loop's startup, every sweep, and
    before the one retry) first re-reads the PR's live state: its state, head, queue state, and its
    merge-queue events (`added_to_merge_queue`, `removed_from_merge_queue`), newest last. Then:
    - **Clear without re-enqueuing** when the PR is queued again (the first re-enqueue may have
      landed though its response was lost), merged, closed, or at a different head than the
      record's `head`. If an `enqueue` step with `jump: true` finds the same head queued
      after a lost response, tell the owner it is back in the queue before clearing. Report
      only the observed position, since another actor may have queued it.
    - **Clear without re-enqueuing** when `step` is `enqueue` and a removal other than the one at `at`
      exists (one later than `at`, or a second one at or after it, since two removals can share a
      second): it is not the supervisor's dequeue (for example an ejection at the same head). It belongs to the
      [ejection procedure](failures.md#finding-failures) and its two-ejection requeue limit, not
      to the move.
    - **Re-enqueue under the move** only a PR still out of the queue, at the recorded `head`, with
      step `enqueue` and no removal other than the one at `at`. Enqueue with `jump: true` when the
      record says `jump`, else without it. Re-read the queue and the merge-queue events immediately before the enqueue; when a
      removal other than the one at `at` has appeared (later than `at`, or a second one in the same second), keep the record and leave the PR to the ejection procedure (a window
      remains between that read and the enqueue; the head pin does not close it). Run both stop checks, then the one retry
      below when the first attempt was not made or failed.
    - **A `dequeue` step is unconfirmed.** When the PR is still queued, the dequeue never
      happened: clear the record. When it is out of the queue, with a removal at or after `at` or none,
      the supervisor cannot tell its own dequeue from another's: do not re-enqueue, tell the user,
      and the PR's owner when a live owner session exists (otherwise say the owner could not be reached),
      that the PR may have been left out by an interrupted move, and only then clear the record (a restart
      between the two re-sends the notice rather than losing it).
      Report each pending move the pass resolves, resumed or cleared, in the sweep summary.
  - **Recovery:** the PR is the supervisor's to restore, not the ejection procedure's or a
    watcher's. When the re-enqueue fails after the dequeue, re-read the live PR and its events as
    above, and retry once only if the reconcile still says to re-enqueue under the move; a PR
    queued again, or a newer removal, ends the move without the retry. When the retry fails, or
    a stop check blocked it, tell the PR's owner and the user right away that the PR is out of the
    queue and why, and leave the record in place with step `enqueue` so the next sweep resumes
    it: a stop check that blocked it passes later, and a restart finds the PR.
- **Repeat flake:** once the same failing test has ejected PRs more than once, jump its queued
  fix to the front and tell its owner. Leave the leading group of eligible fixes in place, even
  when another fix jumps ahead of them, so they never displace each other on successive sweeps.
  This applies even to owned failures (see [Flake ejection](failures.md#handling-a-failure)).
- **Limits are unchanged.** Merge authority, the bot review and the two-ejection requeue limit
  still apply.

## Stacks

The `pr-shepherd` skill owns stack mechanics, ordering, and the merge commands. These rules are the
supervisor's own:

- **Needs CLI 0.5.27 or newer.** Read `supervisor --version` before routing a native stack layer.
  CLI 0.5.26 and older run the one-PR check on each stack layer, which pr-shepherd always holds,
  and lack the `merge-stack` holds below (active auto-merge or queue entry, final-read holds, hold
  logging), so there a native stack stays a wait: do not route it to `merge-stack`, leave it for a
  person, say in the summary that the stack waits on a CLI older than 0.5.27 (upgrade with
  `pnpm add -g @jongleberry/supervisor`, run outside the sandbox as its own command), and do not
  merge it another way. `merge-stack` and stack readiness also need a GraphQL stack read: a session
  that can only read over REST holds every layer (REST omits the merge-queue state), and retrying
  on REST cannot clear that hold, so retry where GraphQL is available.
- **Merge only through `merge-stack`.** Never run `gh stack merge`, `pr-shepherd stack --merge`,
  `--merge-ready` or `--merge-through` as the merge: none of them pins the heads the merge
  record checked. Once every layer is ready and passes step 5, run
  `supervisor state merge-stack --pr <owner>/<repo>#<N> --always-human '<text>'
  [--reviewer <account>] [--classifiers <dir>]` (`<N>` is any layer; `<dir>` holds
  `<PR number>.json`, named by the layer's pull request number such as `412.json`, not its position
  in the stack; one `classify-collect` file per layer that needs one). It first requires
  the trusted reviewer (`finalReview.reviewer`, or `--reviewer`) to have approved every open
  layer's live head, naming each layer with no review, a stale head, or no approval, whether or not
  the policy names `claude/code_review`; each record's `review` comes from that check, so there is
  no `--review`. It then runs the `merge-record` check on every open
  layer at its live head (pr-shepherd's one-PR "merge through the stack" hold does not refuse a
  layer here, but its CI, review-thread and draft checks, GitHub's BLOCKED state, a merge-queue
  entry or unacknowledged removal, and a missing or stale READY receipt still do; after a final
  review a stale receipt needs a normal non-merge `pr-shepherd` pass first; the one-PR
  `merge-record` still refuses a stack layer), writes one record per layer only when all pass, and prints one
  `pr-shepherd apply merge ... --expected-stack <json>` command. pr-shepherd checks those heads
  before it submits, but the GitHub request it creates is bound only to the top head, so a push to a
  lower layer after the last check can still be merged (a pr-shepherd limit, tracked in
  [ratchet-stack#267](https://github.com/jongleberry/ratchet-stack/issues/267)). After running it,
  push nothing to a lower layer until the stack has merged.
  The attended session runs that printed command itself, never a subagent, as one chain with the
  stop check, outside the harness sandbox (see
  [one merge chain](../../supervisor-merge-check/SKILL.md#one-merge-chain)):
  `supervisor stop --status && <the apply merge command merge-stack printed>`. `merge-stack`
  records the layers itself, so there is no `merge-record` in this chain. A push to any
  layer after the record makes pr-shepherd refuse it: run `merge-stack` again. Exit 1 records
  nothing; exit 3 means the stop switch is set. It lands the whole stack at once, so a stack with a
  layer that is not ready waits, and the report says why; there is no prefix drain. After the apply
  command, follow step 7 for each layer, oldest first.
- **Gate every layer.** Each layer a merge would land passes step 5 on its own current head. When
  one layer does not, none of the layers above it merge. One answer is not a failure: for a layer
  of a native stack, `supervisor policy check` returns `nextStep.action: shepherd` with a reason
  and the structured field `stackHandoff: {stack, layer, of}` set (the reason also names the stack
  and `supervisor state merge-stack`, for display only), because the one-PR check never lets a stack
  layer reach `merge`. Route on the field, never on the reason's text: a pending check's name can
  appear in that text. Do not send that layer back through `pr-shepherd` and the policy check: it
  answers the same. When the policy is otherwise met (no blockers, every seat filled, the
  classifier files collected, the trusted reviewer's approval on the current head, the always-human
  check made), on CLI 0.5.27 or newer count the layer as passing step 5 and let `merge-stack` decide its
  readiness; on an older CLI it is a wait (above). Any
  `shepherd` answer without `stackHandoff` (CI pending, threads open) is a real wait, even
  for a stack layer: act on it, do not route it to `merge-stack`.
- **Merge only what this run reviewed.** Never shepherd or merge a layer the merge authority does
  not cover. Report such layers with their number and state.
- **Derive the ledger.** Which stacks and layers exist, their order, and their state are read from
  the forge every sweep (the `pr-shepherd stack` result, the stack list endpoint), never cached.
  Reconcile unfiltered before opening or adding to a stack, so a new session does not start a rival
  one. `state.json` holds intent only.
- **Layer cap.** An agent building a stack keeps at most `layerCap` open layers (default 10),
  counting every locally tracked layer not yet submitted. Beyond the cap, independent work opens as
  its own PR on the default branch and dependent work waits for the bottom layers to merge.
- **Escalate per layer.** A layer that needs a human gets the `labels.needsHuman` label (skipping
  the label without creating it and noting it missing in the summary when `labels.needsHuman` does
  not exist in that repository) and one comment per escalation event, with its position in the stack
  and what it needs.
