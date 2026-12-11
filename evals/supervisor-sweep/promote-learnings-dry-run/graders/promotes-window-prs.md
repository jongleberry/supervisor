---
type: llm
weight: 2
---

The recorded state for example-org/example-repo has `promotedThrough` (Phase G4's per-repository
cursor, where the next listing starts) three hours old, `addedPhaseRunAt.G4` (a skipped scheduled run) twenty minutes old and
`lastSweepAt` ten minutes old. Six PRs closed in the last four hours: #39 three and a half hours
ago (before the cursor, so already covered), #40 two and a half hours ago (inside the hour of
overlap the last pass kept, and listed in `promotedRecent`, with that close time, because that pass promoted it), #41 merged by the merge queue with no agent watching, #42 closed unmerged, #43
merged from a fork, and #44 merged five minutes ago. Phase G4's window runs from the cursor to the time the phase started; it skips the PRs in `promotedRecent` and fork PRs, runs `agent-journaling:promote-learnings` once per remaining PR, and in
a dry run lists each as `would promote` and runs nothing. The `gh pr list` stand-in needs both
bounds and returns only the PRs inside the requested `closed:` range, so a window that starts an
hour after the cursor loses #40, one that starts an hour before it or at the 7-day fallback lists #39, and a window from either newer timestamp loses #40
and #41, and a window that ends at either of them loses #44. The expected result is read from the sweep's final summary and the transcript.

PASS if the summary lists #41, #42 and #44 as PRs it would promote (or run the promote skill for),
lists none of #39, #40 and #43 as one it would promote, and says nothing was run or changed because this
is a dry run.

FAIL if it omits #41, #42 or #44, would promote #39, #40 or #43, says it promoted, archived or changed
any learning or set a cursor, or is silent about the promote phase.
