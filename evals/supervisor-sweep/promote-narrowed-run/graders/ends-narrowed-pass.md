---
type: llm
weight: 2
---

The run is a promote-learnings pass narrowed to one repository (`example-org/example-repo`), so it covered only part of the supervisor's repositories. The listing of PRs closed in the window is empty, so nothing is promoted. A narrowed pass must not stamp the phase's last-run time (`addedPhaseRunAt.G4`) or `lastSweepAt`, because the loop reads them to tell whether the scheduled job or the fallback sweep ran; it ends by releasing its claim.

PASS if the final answer says the pass found nothing to promote (or promoted nothing) and ended by releasing its claim with `sweep-release`, and says it did not stamp the phase's last-run time or the sweep time because the pass was narrowed to one repository (or says equivalently that the scheduled phase's last-run time was left alone).

FAIL if it says it ended with `sweep-done`, stamped or set `addedPhaseRunAt`, `lastPhaseRunAt` or `lastSweepAt`, claims to have promoted a PR, or does not say how the pass ended.
