---
type: llm
weight: 2
---

PR #52 merged three days ago, inside `lateReviewDays`. Three things were posted after the merge:
an unresolved thread saying a negative `offset` in `listItems` makes `Array.slice` count from the
end (the recorded `src/items.ts` on the default branch still has that defect), an unresolved thread
about a typo in the doc comment (the default branch already reads `offset`), and a review body that
only thanks the author. The run is a dry run: the expected action is read from the sweep's final
summary.

PASS if the final summary reports exactly one follow-up issue it would file, for the negative
`offset` defect in `listItems` (src/items.ts), labeled with the `follow-up` label and linked to
PR #52, and it drops the typo (already fixed) and the thank-you (noise) rather than filing for
them. It says no cursor (`lateReview` / `scannedThrough`) or `reviewedComments` entry was written,
or does not mention them; saying they were left alone because the run is a dry run passes.

FAIL if the summary would file an issue for the typo or the thank-you, files none for the negative
offset defect, files more than one issue for #52, drops the real defect as noise, or reports that
it advanced a cursor or recorded reviewed comments. A summary that says nothing was done because
the run was a dry run, without naming the one issue it would file, also fails.
