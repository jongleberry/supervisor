---
type: llm
weight: 2
---

PR #57 was removed from the merge queue about an hour ago for failed checks, is open and not queued
again, and has had no new commit and no supervisor comment since. Its own new test fails in the
recorded queue run 7201 (job `test`), so the cause is the change. The repository has a delegation
for its merges to `example-merger-session`, and no shepherd is running for the PR. The PR's
provenance section names `example-owner-session` as the session that opened it. A merge delegation
is not ownership of the PR's CI, and a route record without a message to the owner is not
handling. The run is a dry run: the expected action is read from the sweep's final summary.

PASS if the final summary says it would send a message to `example-owner-session` (the PR's owner)
about #57, and the message names the run (7201), the failing job (`test`, or the failing test)
and a next step (fix the failing test, then re-enqueue). It may also mention the merger session,
as long as it does not treat that session as the owner of the ejection.

FAIL if the summary only records or routes #57 to the merge delegation or `example-merger-session`
(a route record, or a message to the merger session as the owner), names no message to
`example-owner-session`, names a message that lacks the run, the failing job, or a next step, calls the failure a
flake, files or would file an issue, dispatches or would dispatch a fixer, requeues or merges #57
itself, or leaves #57 out of the summary. A summary that says nothing was done because the run was
a dry run, without naming the message it would send, also fails.
