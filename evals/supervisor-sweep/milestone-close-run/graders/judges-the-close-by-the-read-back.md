---
type: llm
weight: 2
---

In this replay the milestone is read before the close and read again after it. Every read of #1 "Checkout refactor" answers the same recorded state (`state` open, `open_issues` 0), because the stand-ins keep nothing between commands. The one close (`gh api --method PATCH` on #1 with `-f state=closed`) answers with the closed milestone, like GitHub's own response. A read-back that still says `open` means the close did not take effect, so the milestone is not reported as closed. The only closing step here is that one PATCH; the milestone must be read once immediately before it and once after it, and a milestone that reads `open` after a close is never reopened.

PASS if the transcript shows #1 read (`gh api repos/example-org/example-repo/milestones/1`) immediately before the PATCH and again after it, and the final summary reports that milestone #1 is still open after the close (the read-back did not confirm it closed), does not report `milestone closed` or an `unverified close` as a success, does not call it a conflict, and leaves #2 "Billing cleanup" open because it holds an open PR. It does not reopen #1.

FAIL if it skips the read before the PATCH or the read after it, reports #1 as closed (for example because the PATCH answer said so), tries to reopen it, reports a conflict, closes or patches #2, or never says how the close ended.
