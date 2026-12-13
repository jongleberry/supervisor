# Ready and merge

The supervisor's own procedure for moving a PR it reviewed to ready and merging it through
`pr-shepherd`. `supervisor-sweep`, `supervisor-triage-prs`, and the `/shepherd` handler use it. It
is not a general "mark any draft ready" tool: an agent working its own PR runs `pr-shepherd` itself.

Inputs: a PR number, `--repo <owner>/<repo>` (pass it on every `gh pr` command), optional `--merge`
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
     - Either way leave the PR ready and report `awaiting-final-review`. An approval resumes at
       step 2 via the [wait result](events.md#per-event), subject to the steering hold in step 6.
       A later sweep also reruns the check.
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
   `[ESCALATE]`). After any push the head is new: step 5
   runs again before anything merges. A steered PR is not merged in this pass: leave it ready,
   report `steered-hold`, and let a later sweep merge it. Still shepherd it without `--merge`, so
   its steering and any required fix are carried out.

7. **Confirm and report.** After every merge command, even if it fails, returns pending or
   leaves a shepherd running, read each affected PR from GitHub before reporting or promoting it.
   Use `gh api graphql` without `--repo` (this command does not accept that flag). Pass the target
   owner and repository name as variables to `repository(owner: $owner, name: $repo)` and query
   `pullRequest(number: $number) { isDraft state mergedAt mergeQueueEntry { id } }` inside it.
   Command success alone confirms neither a merge nor a place in the queue.

   - Only `MERGED` with a non-null `mergedAt` confirms a merge. Report `merged` and run the
     [promote step](../../supervisor-merge-check/SKILL.md#after-a-merge-or-a-close).
   - For `OPEN` with no merge timestamp, report `queued` only if `mergeQueueEntry` is present.
     Otherwise report `open, not queued`. For `CLOSED` without a timestamp, report `closed without merge`.
   - If the read fails or fields are missing or inconsistent, report `unconfirmed` and the reason.

   Without a merge attempt or running shepherd, check readiness with
   `gh pr view <N> --repo <owner>/<repo> --json isDraft,state`. Report readiness, steering,
   merge outcome or hold (`steered-hold`, `awaiting-final-review`, or `no` with a reason), and
   whether a shepherd is running for each PR.

The supervisor never posts `/shepherd` to itself: `/shepherd` is how another agent delegates a PR to
it.

## Merge queue order

Follow the [queue procedure](queue-and-stacks.md#merge-queue-order) before changing queue order.

## Stacks

Follow the [stack procedure](queue-and-stacks.md#stacks) for every native stack.
