# Phase D - Issue triage

Every open issue ends in a milestone or a project, closed, worked on now, or held for a later sweep
(a one-off past the dispatch cap). A milestone groups several issues that share one theme; a
one-off issue gets no milestone. Work through the
`github-issue` skill, under the scope's `taxonomy`. Without `taxonomy`, use each repository's own
open milestones and projects.

## Delegations first

Before the list, read the delegations once: `supervisor state show delegations`. An issue matches a
delegation when its repository and kind of work fall in the delegation's `area` (the most specific
area wins; see [delegations](../../supervisor-loop/references/delegations.md)). Route an owned issue
to its owner: one message and a `routed` record, then move on. Do not diagnose, triage, or dispatch
a fixer for it, and do not assign it a milestone here. In a dry run, report the route without
sending the message or writing the record. Only an unowned issue goes through the steps below.

## List

A mechanical-tier subagent per owner builds the list from the repositories selected in supervisor-loop
[Step 1](../../supervisor-loop/SKILL.md#step-1---preflight), never from an owner-wide search (that
returns archived and unselected repositories). Per repository, list open issues with no milestone
and no project (`gh issue list --repo <owner>/<repo> --state open --search 'no:milestone no:project' --limit 1000 --json number,title,body,labels --jq '...'`,
with `<owner>/<repo>` in every output row). A result of exactly 1000 means there are more: page, or
narrow by creation date, until all are read.

Exclude an issue only when an OPEN PR is linked to it. A search's `-linked:pr` also matches closed
and merged PRs, so check state: one GraphQL query per repository for all listed issues, aliasing
`issue(number: N) { closedByPullRequestsReferences(first: 10, includeClosedPrs: true) { nodes { number state } } }`.
Paginate on `hasNextPage` before deciding no open PR exists.

Leave an umbrella or tracking issue (a parent that lists children) alone when its children are
sorted.

## Decide

- **Assign** an existing milestone only when the issue is part of the theme it groups, or the
  best-fitting project. Never put a one-off in a milestone to give it one. Every issue in a repository listed in
  `taxonomy.projectByRepo` joins that project. Sensitive issues go in `taxonomy.sensitiveIssueRepo`.
- **Create a milestone** when several open issues share one theme and its name is clear (for
  example a multi-issue refactor split into steps). Report it as `milestone created`. Never create a
  milestone for one issue, never create a project, and never reopen a closed milestone (except to undo a close that raced with new work, below).
- **Close a milestone** only when nothing is left in it: 0 open issues and 0 open PRs, at least
  one closed item, no due date in the future, and neither created nor updated in the last 24 hours.
  Read its description first, and leave it open when the title or description describes a standing
  category (which issues belong in it) rather than work that ends: an empty category is normal, and
  a wrong close cannot be undone here. When unsure, leave it open and list it as `needs decision`.
  Read each repository's open milestones with
  `gh api 'repos/<owner>/<repo>/milestones?state=open&per_page=100' --paginate --jq '.[] | {repo: "<owner>/<repo>", number, title, description, open_issues, closed_issues, due_on, created_at, updated_at}'`
  (`open_issues` counts open PRs too). Close one with
  `gh api --method PATCH repos/<owner>/<repo>/milestones/<number> -f state=closed`. Close at most one
  per repository per sweep; report the rest as `would close` and leave them for the next sweep.
  Work can land after the read (a PR opened into the milestone), so read the milestone again
  immediately before the PATCH (`gh api repos/<owner>/<repo>/milestones/<number>`) and skip it,
  with no close, unless `open_issues` is still 0 and `updated_at` is unchanged. After the PATCH, read
  it once more and judge it by its `state` first. `closed` with `open_issues` 0: report
  `milestone closed`. `open`: the close did not take effect, or something reopened it, so write
  nothing and never reopen it; report only that the milestone is still open, as a note and not a
  conflict, since no close was left standing. `closed` with `open_issues` above 0: work joined the
  milestone
  between that read and the PATCH (GitHub has no conditional PATCH, so this read is the safety
  net): reopen it at once with
  `gh api --method PATCH repos/<owner>/<repo>/milestones/<number> -f state=open`, read it back
  again, and report a conflict in the summary naming the repository (`<owner>/<repo>`), the
  milestone, and its open issues or PRs, and whether it is open again. If the reopen fails or the
  second read does not say `open`, report that failure with the same names, so a person can reopen
  it. If the PATCH response or the read-back fails, read the milestone once more and apply the same
  state check to that read: reopen only when it confirms `closed` with open work, and for an
  already `open` milestone skip the write. If verification still fails, report `unverified close`
  naming the repository and milestone, so a person checks it: the next sweep lists only open
  milestones and will not catch it. If the close PATCH fails outright or the read says anything
  else, report an error, not a close.
  In a `report` scope or on `--dry-run`, close nothing and list each qualifying milestone as
  `would close`.
- **Close** an issue already fixed on the default branch, and a duplicate (`Duplicate of #N`). Look
  for a duplicate only when a title or body suggests one. An implementation-tier subagent verifies
  each against the current default branch first. Close with a comment and the right `state_reason`.
- **Work on now** an issue with no theme (a one-off, or a flaky test): it needs no milestone, and
  one held back for a later sweep stays without one.
  Dispatch a fixer (an implementation-tier worker or a fitting workspace agent), as for a flake (see
  [failures](../../supervisor-loop/references/failures.md)). It is not listed for the owner.
  Every dispatch counts toward the sweep-wide `sweepCap.dispatches` cap (default `5`; see
  [Per-sweep cap](../SKILL.md#rules-for-every-phase)). Prioritize flaky-test issues ahead of
  one-offs; flaky-test issues are exempt from the per-repository 5-one-off limit below, but still
  count toward `sweepCap.dispatches`. Within the remaining `sweepCap.dispatches` budget, dispatch at
  most 5 new one-off fixers per repository per sweep, oldest issue first; later sweeps pick up the
  rest, do not record held-back issues in `routed`, and report the held-back count in the summary.
  Flaky-test issues follow [failures](../../supervisor-loop/references/failures.md): each gets a
  fixer (up to `sweepCap.dispatches`) or a confirmed owner (an open fix PR or an agent claim), and
  an assignee alone does not suppress dispatch. Skip a one-off that already has an assignee, or a
  recorded dispatch younger than 24 hours (the record's `at`), or a linked open PR; otherwise
  dispatch again and say `re-dispatched` in the summary. `routed` is a list of
  `{what, to, at, evidence?, issue?, note?, doneAt?}` (`doneAt` marks finished work; a done record is dropped
  after 7 days, longer than this 24-hour look-back) with no issue key, so match a record whose `what` or
  `issue` text contains `<owner>/<repo>#N` not followed by another digit.
- **Needs decision** is left only for urgent or risky work the merge policy would send to a person
  anyway, a reorganization of existing taxonomy, and an issue the sweep cannot classify. List each
  once as a `needs decision` summary line, deduped on `escalations` (key `<owner>/<repo>#N`). It is
  a Phase H escalation (label, comment, notification) only when it is urgent.

## Projects

Projects need a token with the project scopes (checked in Preflight). When they are missing, skip
only the project step and say so in the summary.
