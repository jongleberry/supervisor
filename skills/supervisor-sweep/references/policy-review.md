# Phase P - Merge policy review

Review the supervisor's own merge decisions since the last review and propose policy tuning in both
directions: autonomous merges that should have gone to a person (tighten), and pull requests that
went to a person but could safely have merged (loosen). The output is proposals for the user. Never
edit the merge policy, the classifier prompts or the always-human list: those files are always-human
and a proposal is only a proposal. Make no GitHub write; the one exception is a CLI defect issue
(step 6).

A subagent may do the reading and grouping. The supervisor session writes the report and sends the
escalation itself.

## 1. Window and inputs

- `cutoff`: capture the current UTC time before reading anything. The window is the previous
  report's `cutoff` line (the newest file in `<stateDir>/policy-review/`) up to this `cutoff`, so a
  decision logged while the review runs falls in the next window and none is lost. With no earlier
  report, the window starts 14 days ago. `lastPhaseRunAt.P` only paces the weekly cadence; it is
  not the window start. Name the window in the report.
- Carried items: the newest earlier report's "open" (held, still open), "unlanded" (recorded
  merges not yet landed) and "unchecked" (GitHub reads that failed) lists are re-examined this run
  with the decisions they came from, whatever their age.
- Decisions: `supervisor policy log --since <window start> --json`; drop entries recorded after
  `cutoff`. Each entry is one policy evaluation:
  `outcome` (`merge`, `person`, `blocked`, `closed`, `pending`), the rules that matched, overrides, missing
  classifiers, classifier answers with reasons, seats, blockers and whether it was recorded. The
  log keeps the newest 1000 entries and never reads GitHub. Drop every entry whose `outcome` is
  `held` (`merge-stack` stopped on a stack hold such as an unknown queue state or a missing READY
  receipt): it is not a policy decision, so it is no tighten or loosen
  signal and does not count toward the counts per outcome. It may explain why a stack did not merge.
  Drop every entry whose `outcome` is `closed` the same way (a check of a PR that was already merged
  or closed, so nothing was decided). An older entry may say `blocked` for such a PR, with the blocker
  "The pull request is not open": drop it too.
- Merges: `supervisor state merge-records` (one JSON line per autonomous merge). A record is
  written before the merge or enqueue, so confirm each on GitHub (`mergedAt` set, merge commit on
  the default branch) before treating it as a merge; a PR ejected from the queue or still open is
  not one yet: list it under "unlanded" and carry it, and when it lands later it gets the tighten
  checks in that later review. Also read `supervisor state show routed`.
- GitHub, read only (`gh pr view`, `gh api` GETs, `gh pr list`), for each PR you examine. The log
  records no final outcome, so read how every held PR ended (`person` or `blocked` decision, and each
  carried "open" item) in ONE batched GraphQL query, not one read per PR: one aliased `pullRequest`
  field per PR under a `repository` block per repository (split into a few queries only when the
  list is long):

  ```
  gh api graphql -f query='query {
    r0: repository(owner: "OWNER", name: "REPO") {
      p12: pullRequest(number: 12) { state merged mergedAt closedAt headRefOid mergedBy { login } }
      p15: pullRequest(number: 15) { state merged mergedAt closedAt headRefOid mergedBy { login } }
    }
  }'
  ```

  `headRefOid` differing from the logged `head` means it changed after that decision. A PR missing
  from the answer, or an error, goes under "unchecked".

Read the policy file the config names for context only. Do not paste its content into the report
outside the proposal that quotes the line it would change.

## 2. Tighten signals

For each autonomously merged PR (a `merge` entry with a record), check whether any of these happened:

- It was reverted, or a later PR reverts part of it.
- A later PR fixes or follows up on it (same files, "fix", "follow-up", "regression" in the title or
  body, or a closing reference to an issue it opened).
- The default branch's CI or a downstream or consumer check failed right after it. Use the
  `routed` entries and Phase G's handled failures in the window; match them to the merge by time and
  paths.
- A review thread was left unresolved at merge or opened after it (`supervisor state late-review
  <owner>/<repo>#<N>`).
- The merged head differs from the recorded head, or the head lacks the final reviewer's approval.
- A classifier answer admits a partial read ("could not see", "truncated", "only the first").
- The diff was very large and merged as routine (a rule meant for small changes).
- A dependency or lockfile rule carried non-dependency files (source, workflow or config changes
  riding along).

A PR with no signal stays out of the report. Count a signal once per PR.

## 3. Loosen signals

Group the entries by pull request, recorded head, outcome and the same `rules` and `blockers` first:
the log holds every check, so repeated identical checks of one head are one decision, and count the PR
once toward a pattern. A blocker that cleared while a rule still held the PR is a separate decision. Ignore `pending` entries
when deciding whether a hold was cleared: discard an earlier hold only when a later `merge` decision
for the same PR and head supersedes it, and no other check clears it (a person merging unchanged
is the loosen signal). For each
resulting `person` or `blocked` decision, record what the PR changed, which rule, override or blocker
held it (`rules`, `blockers`, missing classifiers, and `unapprovedFiles`: the changed files whose
verdict was not `approves`, on entries from supervisor 0.5.29 or newer), and how it ended on GitHub:

- Merged unchanged by a person: a candidate to loosen.
- Changed before merging, or closed: the person was needed. Not a candidate.
- Still open: unknown. List it under "open" in the report with its head, and re-check it in the
  next review, whatever its age, so a later unchanged merge by a person is still counted.

Look for patterns that recur: the same hard path rule holding dependency-only manifest changes, or
a content rule firing on moved text, fixtures or temporary files. Treat `pending` entries as
neither; they only mean nobody was needed yet.

## 4. Group into proposals

Group findings into patterns with a count and up to three example PR links. Each pattern gets one
proposal and what it adds:

| Part      | Content                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------ |
| Direction | tighten or loosen                                                                                                  |
| Evidence  | pattern, count, example links                                                                                      |
| Proposal  | one concrete change: a glob, an override condition, classifier prompt wording, or a supervisor CLI issue           |
| Risk      | what the change could newly let merge (loosen) or newly hold (tighten), stated as a case, not as a general warning |

Prefer the narrowest change that covers the pattern. Rank by count, then by the harm of a tighten
signal (a revert or red default branch outranks a nit). One occurrence is an anecdote: list it
under "single cases" without a proposal unless it was a revert or a red default branch.

## 5. Limits

State in the report what the review could not see:

- Entries before the decision log existed (the first review after upgrading has a short window) and
  entries the 1000-entry cap dropped.
- A policy or classifier change inside the window: findings from before it may no longer apply.
  Say which decisions straddle it.
- Pull requests the log never saw (merged by hand, or evaluated outside the supervisor).
- A GitHub read that failed or was rate-limited: list the PRs under "unchecked" so the next review
  retries them.

## 6. Report and escalation

1. Always write the report, even with no proposals, to `<stateDir>/policy-review/<YYYY-MM-DD>.md`
   (create the directory with mode `0700` and the file with mode `0600`; suffix `-2` for a second
   run on the same date). Its first lines are `cutoff: <UTC time>` (the next window starts there)
   and the window. It holds the counts per outcome, the proposals grouped by direction, the single
   cases, the "open", "unlanded" and "unchecked" lists and the limits. It stays in `stateDir`: never
   commit it, attach it to a pull request or issue, or paste it into a comment.
2. A proposal that is a supervisor CLI defect (the log lacks a field the review needed, a
   command's answer was wrong) goes to the CLI's own repository as an issue through `github-issue`,
   deduplicated against open issues, counted against `sweepCap.issues`, with a generic title and
   no private repository names, owners, hostnames or logins in it. Never file an issue for a
   policy or classifier proposal: those are for the user. When every scope is in `report` mode,
   file nothing: list the defect in the report and the summary as `would file`.
3. Send one notification through the Phase H escalation path: the top three to five proposals,
   one line each with direction and count, and the report path. Dedupe on `escalations` under
   `policy-review:<report file name>` (for example `policy-review:<YYYY-MM-DD>-2`), so a second
   report on the same date still notifies. No label or comment, since no pull request or issue is the
   subject. In a `report` scope the notification is a summary line only. With no signals at all,
   send nothing: say "merge policy review: no proposals" in the summary; the report still holds the cutoff.
4. Record the run as the cadence rules in the
   [sweep skill](../SKILL.md#phase-p---merge-policy-review) say, once the report is written.
