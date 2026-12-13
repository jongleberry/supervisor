# Ready and merge

The supervisor's own procedure for moving a PR it reviewed to ready and merging it through
`pr-shepherd`. `supervisor-sweep`, `supervisor-triage-prs`, and the `/shepherd` handler use it. It
is not a general "mark any draft ready" tool: an agent working its own PR runs `pr-shepherd` itself.

Inputs: a PR number, `--repo <owner>/<repo>` (pass it on every `gh` command), optional `--merge`
(only for a PR the [merge authority](../../supervisor-merge-check/SKILL.md) may cover), and optional
`--steer-file <path>`. The [configuration](config.md) supplies the policy;
stop and ask when it is missing.

In a scope in `report` mode, run step 1 only and report what the later steps would have done.

1. **Resolve and light review.** Resolve the PR in `--repo`; reject one from another repository.
   Record `headRefOid`, read the diff and CI state, and decide whether `pr-shepherd` needs direction
   (for example "prefer the general fix over a narrow band-aid"). Write steering with a file-writing
   tool, never shell interpolation, and read it back in full.
2. **Preflight.** Before every mutation below, run `supervisor stop --status` and go no further on
   any exit but 0 (see the [stop switch](stop-switch.md); a loop-only stop does not block merges), then re-read `headRefOid`; if it moved,
   return for re-review.
   Before starting shepherd, if `mergeAuthority.dismissStaleBotReviews` is nonempty, follow
   [dismiss stale bot reviews](dismiss-stale-bot-reviews.md) even when another shepherd watches
   the PR. Never dismiss a person’s review or the trusted final reviewer’s review.
   Run `pr-shepherd`; exit 17 (`WATCHED`) means another live `pr-shepherd`
   already watches the PR, so leave it.
3. **Steer (optional).** Post the reviewed steering file as an ordinary comment with
   `gh pr comment <N> --repo <owner>/<repo> --body-file <path>`, a file written and checked per the
   [body-file rule](../../supervisor-sweep/SKILL.md#rules-for-every-phase). Reject an empty file.
4. **Mark ready.** Run `gh pr ready <N> --repo <owner>/<repo>` for a draft (the supervisor
   does this itself: `pr-shepherd` marks ready only clean drafts with auto mark-ready on). Do not
   apply any label here; Phase B selects open PRs by their supervisor provenance section.
5. **Check the merge authority (only with `--merge`).** Run every step of
   [supervisor-merge-check](../../supervisor-merge-check/SKILL.md#steps) for the current head, and again after new
   commits. A printed enqueue or requeue command counts as a merge. The policy check is
   `supervisor policy check <owner>/<repo> <N> --json` (omitting `--dir` resolves both
   `mergeAuthority.policy` and `<checkoutRoot>/<repo>` from the configuration; passing `--dir`
   explicitly skips resolving the policy directory and checkout from config, though
   `mergeAuthority.requiredAlwaysHuman` still applies with `--supervisor-policy` or `--repo-dir`);
   keep its output in a file,
   and merge only the head in its `pull.head`.
   - When the policy check's next step is `request_review`, request a final review of the current
     head, at most once per head. The record, in both modes, is the `escalations` key
     `final-review:<owner>/<repo>#<N>@<head>`: read it with `supervisor state show escalations`.
     When it is present, send nothing. When it is absent, request the review, then write it with
     `supervisor state set escalations 'final-review:<owner>/<repo>#<N>@<head>' --json '"<ISO time>"'`.
     A new head is a new key, so a pushed fix gets a new request. The marker is bookkeeping: it does
     not make the PR's merge tracked, and `supervisor wait` deletes it when the PR merges.
     - **How:** `finalReview.request` lists the ways, tried in this order: `label`, then `session`.
       An empty list requests nothing and writes no `escalations` record, so the PR stays
       `awaiting-final-review` until a person requests the review. With `label` listed, add the label and never message the
       session unless the label cannot be added (for example, no permission). The fallbacks reach
       code-reviewer only from some harnesses. `session` alone
       means message the session. `<label>` below is `finalReview.label`, default
       `final-review:requested`.
     - **Label:** add it with
       `gh api --method POST repos/<owner>/<repo>/issues/<N>/labels -f "labels[]=$label"`, with the
       shell variable `label` set to `<label>` so a label with a quote is passed as data. Use this
       REST endpoint because `gh pr edit --add-label` rejects a label the repository has not
       defined. code-reviewer's review loop picks it up and posts the review as the trusted
       reviewer. If `<label>` is still on the PR from an older head, remove it first with
       `gh api --method DELETE 'repos/<owner>/<repo>/issues/<N>/labels/<label>'` (quote the path, and
       URL-encode `<label>` when it has a space or other reserved character), then add it, so the
       label trigger fires for this head. Skip a PR that carries `final-review:in-progress`: that
       review is running, and code-reviewer reruns it for a newer head. Approval is the reviewer
       bot's Approve review of the head plus a `Final Code Review` check on that head that
       completed with `success`; no label records it. The label carries no depth; the reviewer
       picks its own, so `nextStep.depth` reaches it only by the session message.
     - **Declined:** a `Final Code Review` check at `action_required` with a decline comment means
       code-reviewer refused the PR: it has merge conflicts, its stack is not based on the default
       branch, or its base is not the default branch and it is not in a native GitHub stack.
       Resolve that cause (rebase, or fix the base), then request the review again with the
       configured `finalReview.request` methods above; with the label method, use the same
       remove-then-add sequence. If no methods are configured, send nothing. A decline clears the
       request for that head, so request again even when the head did not change (a retarget
       leaves it the same): drop the `final-review:<owner>/<repo>#<N>@<head>` entry from
       `escalations` with `supervisor state remove escalations '<key>'`, then write it again
       after the request. Re-adding the label without fixing the cause changes nothing.
     - **Session (fallback):** message the final reviewer's session (the `code-reviewer` loop
       session) with the PR, head and `nextStep.depth`, or run
       `code-reviewer run --repo <repo> --pr <n>`.
     - A draft, or any review that must not touch GitHub, uses the `--no-claim` path in the
       sweep's [Who reviews](../../supervisor-sweep/SKILL.md#rules-for-every-phase)
       rule instead. The label add and the session message are mutations: `--dry-run` reports them
       ("would add `<label>`") and runs neither.
     - Either way leave the PR ready and report `awaiting-final-review`. A later sweep reruns the
       check. Nothing waits on the reviewer.
   - When `finalReview.status` is configured, run it too: exit 0 means the newest final review
     approved the current head. Any other exit code means do not merge.
   - When the policy check's next step is `shepherd`, the policy allows the merge but
     `pr-shepherd` would not merge the head yet, often because a check is pending. Leave the PR
     ready, run `pr-shepherd` on it, and rerun the check on the head it reaches. Do not escalate.
     Exception: first tell whether the PR is a layer of a native stack (`stackHandoff` is set, the
     reason names `layer P of N in native stack #S`, or the stack membership the loop reads). Such a
     layer is never merged one PR at a time, so rerunning gives the same answer, and on a CLI older
     than 0.5.27 (which never sets `stackHandoff`) it would repeat forever. Do not rerun: apply the
     CLI gate in [Stacks](#stacks) ("Gate every layer"), which on 0.5.27 or newer sends a layer with
     `stackHandoff` to `merge-stack`, and on an older CLI leaves the stack for a person with a
     report that it needs an upgrade. Rerun only for a PR outside a stack.
   - When the policy check's next step is `shadow`, the merge depends on a rule in
     `mergeAuthority.shadowRules`. Do not merge and do not escalate: leave the PR ready and report
     `would have merged`, naming the rules in `nextStep.rules`.
   - Any other outcome than "may merge" leaves the PR ready and escalated. Each check logged its
     reasons (matched rules, classifier answers, seats, blockers) as one entry in the policy decision
     log: tell the person `supervisor policy log --pr <owner>/<repo>#<N>` shows what held the head,
     and do not re-derive it.

   This gate is procedural: GitHub enforces a review only through a required status check, or
   branch protection that dismisses stale approvals, which the consuming repository owns.

6. **Merge through `pr-shepherd` (only with `--merge`, and only when step 5 said the supervisor may
   merge this head).** Get the merge command from `pr-shepherd` as the `pr-shepherd` skill directs,
   then run the record, the stop check and that command as one `&&` chain, outside the harness
   sandbox (see [one merge chain](../../supervisor-merge-check/SKILL.md#one-merge-chain)):

   ```bash
   supervisor state merge-record --pr <owner>/<repo>#<N> --head <sha> ... \
     && supervisor stop --status && <the merge command pr-shepherd printed>
   ```

   `--pr` and `--head` must match the merge command's `--match-head-commit`. A stack merges only
   through `supervisor state merge-stack`, per [Stacks](#stacks). The supervisor
   session runs each PR's shepherd poll itself. A subagent never runs a `pr-shepherd` poll
   (`pr-shepherd [PR]` or `pr-shepherd stack`); the fixer runs the printed post-push
   `pr-shepherd apply` commands from its own worktree, so `--require-sha HEAD` resolves to the
   commit it pushed. Run the shepherd from `<checkoutRoot>/<name>` so the repository's own
   configuration loads (`--until-terminal` exits on every TRIAGE and is rerun until `[CANCEL]` or
   `[ESCALATE]`). Once the merge succeeds, run the
   [promote step](../../supervisor-merge-check/SKILL.md#after-a-merge-or-a-close). After any push the head is new: step 5
   runs again before anything merges. A steered PR is not merged in this pass: leave it ready,
   report `steered-hold`, and let a later sweep merge it. Still shepherd it without `--merge`, so
   its steering and any required fix are carried out.

7. **Verify and report.** For a PR with no shepherd running,
   `gh pr view <N> --repo <owner>/<repo> --json isDraft,state`. Report per PR: ready, steered, merge
   (merged, pending, steered-hold, awaiting-final-review, no), `pr-shepherd` (running or no), and
   the reason for any `no`.

The supervisor never posts `/shepherd` to itself: `/shepherd` is how another agent delegates a PR to
it.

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
    3. After a re-enqueue is confirmed, clear it with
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
      record's `head`.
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
- **Example:** when a flaky test keeps ejecting merge groups, the supervisor may jump that
  flake's fix PR to the front, so the PRs behind it pass once the fix lands.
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
  layer that is not ready waits, and the report says why; there is no prefix drain. Once the apply
  merge succeeds, run the
  [promote step](../../supervisor-merge-check/SKILL.md#after-a-merge-or-a-close) for each layer it
  confirmed merged, oldest first.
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
