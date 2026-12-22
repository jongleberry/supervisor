# Loop 7: late reviews → follow-up issues

A review comment can arrive after its PR merged, or a PR can merge with a review thread still open. Either way the comment would be lost. This loop finds those comments and turns the real ones into follow-up issues.

[Back to the graph](graph.md)

```mermaid
flowchart LR
  M[Merged PR] --> S[Scan for late or unresolved comments]
  S --> V[Verify against the default branch]
  V -->|addressed, not actionable, or a duplicate| D[Drop]
  V -->|real| I[Follow-up issue, one per root cause]
  I --> W[Fix, through backlog or dispatch]
  I -->|shows a missing rule| CR[Change request, loop 2]
```

## Finding them

A comment is harvested when it was created after the PR merged, or was still unresolved when it merged. Review comments, review threads and review bodies all count.

- **On merge:** as soon as the supervisor sees a PR merge, it checks that one PR.
- **Each sweep, incrementally:**
  - every PR merged since the last scan, within a window (default 14 days)
  - older merges in the window that have new review activity

A sweep reads only PRs updated since its last scan, and never the whole window again: that rescan used most of the scan's GraphQL points, which every agent on the account shares. A new comment and a late review both move a PR's update time. Reopening a thread does not, so a thread reopened after the merge is missed unless something else happens on that PR. Late review bodies appear in no comment list, so they are read per PR.

Cursors advance only after a scan succeeds, so a failed or skipped scan never hides a comment. A list of handled comment ids prevents duplicate issues between the on-merge check and the sweep.

## Filing

- Each comment is checked against the current default branch. Anything already addressed, not actionable, or a duplicate of an open issue is dropped.
- What remains is filed as one issue per root cause, with the configured `labels.followUp` label (default `follow-up`) and a non-closing link to the PR and comment. Repositories that preflight reports as missing the label are skipped up front and listed in the summary, with their comments left unreviewed and their cursors unadvanced; the next scan starts at the old cursor even when it is older than the late-review window, because the cursor, seeded to the window start when it was unset, is the only record.
- A comment counts as handled only once its issue's label and link are verified. If labelling or linking is blocked, the comment stays unhandled and a later sweep retries it.

When a late comment shows that a skill or rule is missing, for example the same review finding on several PRs, it also becomes a change request in [loop 2](skill-feedback.md).
