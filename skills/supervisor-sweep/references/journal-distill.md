# Phase E - Journal distill

Agents write journal entries with agent-blackboard's own MCP tools. This phase turns those entries into follow-ups with agent-blackboard's own distill skill
and tools, without wrapping them. How agent-blackboard exports, partitions, or bounds sessions
belongs to agent-blackboard, not this skill.

Confirm `distill.sessionDays` is configured before running; stop and ask when it is missing.
`distill.retroDays` is deprecated and ignored.

## Enforce scope

Once per scope:

1. Run the distill skill once for the scope with these inputs: no `since`, `inactiveForHours` =
   `distill.sessionDays * 24` (passed to `snapshot_export`), a repository filter naming that
   scope's repositories, and `archive` = `distill.archive`. Every sweep distills every unarchived
   session that has been inactive that long. When `distill.archive` is true, archiving is what takes
   a handled session out of the next window. When it is false, the same sessions are distilled again
   on each sweep, and the `github-issue` skill's duplicate search stops repeat filings.
2. File the verified follow-ups through the `github-issue` skill, each in the repository it
   concerns, up to the sweep's remaining `sweepCap.issues` budget (see
   [Per-sweep cap](../SKILL.md#rules-for-every-phase)). A finding about a private repository stays
   in that repository. If `sweepCap.issues` is reached, stop filing and report how many verified
   follow-ups were held back for the next sweep.
3. Archive only the sessions whose follow-ups were all filed (and only when `distill.archive` is
   true); do not archive sessions with held-back follow-ups. Either way, remove the local snapshot
   and its partitions in cleanup.
4. When Phase E succeeds for a scope that had a recorded Phase E blocker in `escalations`, remove
   that resolved key (`supervisor state remove escalations <key>`).
5. Keep no cursor for Phase E. Held-back follow-ups, a failed distill, a `report` scope and an
   interrupted sweep all leave their sessions unarchived, so the next sweep reads them again.

## Carve-out proposals

An orchestrator that owns a repository's merges journals a carve-out proposal when the policy
itself refuses a class of change it judges safe (see
[supervisor-merge-check](../../supervisor-merge-check/SKILL.md)). The orchestrator never files an
issue for it; only this phase does, after deduplication:

1. **Where it goes.** The repository the proposal concerns, and only a repository in an `enforce`
   scope. A `report` scope files nothing: list its proposals in the sweep summary as `would file`. A
   carve-out for the supervisor policy goes to the repository that holds that policy (the one
   `mergeAuthority.policy` points into). A carve-out for a repository's own policy
   (`.supervisor/approvals.yml`, `.claude/approvals.yml`) goes to that repository. A proposal about
   a repository no scope covers is not filed. When its root cause is in an upstream project outside
   the configured scopes (a runtime like Bun, a package manager, a third-party dependency), never
   file anything upstream: put the proposal, the upstream project and the evidence in the sweep
   summary as a question for the person, and treat it as an escalation. A proposal about a private
   repository files only the general rule.
2. **Judge before filing.** File a proposal only if it is still relevant and useful, and valid
   against the current default branch: the rule it names still refuses that class of change, the
   class is described concretely, and the safety argument holds. Drop a stale or invalid proposal
   and record why in the summary. Adding a carve-out to a policy file is what a proposal asks for;
   never file one whose carve-out would let a change _to_ an always-human path or a policy file
   (`.supervisor/**`, `.claude/approvals.yml`, `.claude/classifiers/**`) merge without a person.
   Drop it and record why.
3. **File through `github-issue`**, one issue per distinct proposal, deduplicated: the skill's
   duplicate search, and proposals naming the same refusing rule and the same class of change are
   one issue that cites each PR. It counts against `sweepCap.issues` like any other follow-up. The
   issue changes no policy: a person decides.

## Escalation decisions

Decision entries (see
[escalation answers](../../supervisor-loop/references/escalation-answers.md)) are distilled with
the other entries, in the same run:

1. Group decisions by the question they answer, across sessions and repositories, not by wording.
   Match each exported decision against earlier decisions too, archived sessions included: search
   decision entries across sessions with agent-blackboard's search tool, live from the journal. The
   export holds only inactive, unarchived sessions and is not the whole record.
2. A group where the same answer was given twice, or once "from now on", becomes a proposed rule
   when at least one of those answers has not expired; an expired answer still counts toward the
   two. The rule is a merge-policy rule, a config value, an `AGENTS.md`
   line, or a principle in a shared skill. File it as a change request ([loop
   2](../../../docs/skill-feedback.md)) against the repository that owns the rule, naming the
   decisions behind it. Verify first that the default branch does not already hold the rule. A
   decision about a private repository stays private: only the general rule is filed.
3. A group seen once is filed as nothing unless item 2 applies to it. A group whose answers have
   all expired is evidence only and is filed as nothing.
4. Report two numbers for the summary, computed live and kept nowhere, from all decisions in the
   last 7 days read from the journal, active sessions included (not from this run's export):
   escalations per week (those decisions) and the repeat share (those decisions whose question
   already had the same answer earlier in the journal, divided by all of them).

## Journal coverage

Computed live every sweep and stored nowhere (no state key, file or cache); the journal can be read
only through MCP tools, so this is a procedure and not a CLI command. It runs in every scope, in
`report` too, because it only reads. Per repository in the scope:

1. Capture the time `T` when Phase E starts. The window is `[previous lastSweepAt, T)`, or the last
   24 hours before `T` when `lastSweepAt` is unset. When `phaseSchedules.E` gives Phase E its own
   job, use `lastPhaseRunAt.E` in place of `lastSweepAt` (a phase-scoped run does not set
   `lastSweepAt`). Nothing records `T`, so a PR merged between `T`
   and `sweep-done` falls in neither this window nor the next, which starts at the new
   `lastSweepAt`. Accept that gap at the edge. A sweep scoped with `--repo` also moves
   `lastSweepAt`, so the next sweep's window for the repositories it skipped starts late; the
   ratio for them can then miss PRs. The metric is read-only, so the effect is a misreported ratio,
   not lost data.
2. List the window's PRs with `gh pr list --repo <owner>/<repo> --state merged --search
   "merged:<start>..<T>" --limit 1000 --json number,author,body,comments`, as a whole result, before any
   `--jq` filter. A result of exactly 1000 PRs is capped: split the window at a timestamp into two
   parts that share no instant (`<start>..<mid>` and `<mid>..<T>`, with the shared bound assigned to
   one part), repeat on any part that is capped, and deduplicate by PR number. When the parts
   cannot be made to cover the window, report `journal coverage: incomplete` for the repository
   instead of a ratio.
3. Keep a PR only when its description holds a provenance section (the lines from
   `<!-- supervisor:provenance v1 -->` to `<!-- /supervisor:provenance -->`) with `- role: author`
   or `- role: shepherd`; its `- session: <id>` line is the session. A shepherd's `pr_update`
   replaces the author's section, so a shepherded agent PR shows only `role: shepherd`: either
   role counts as agent-worked, and the session is the latest owner's. A PR opened before
   provenance moved into the description has a comment by the PR's own author (the comment node's
   `author.login`) that starts with the marker line and has `- role: author` instead. The list
   call returns at most 100 comments per PR. Page through the rest only when the description holds
   no such section and the comments fetched so far hold no such author claim (`role: author`, by
   the PR's author): a section with another role, or a comment by someone else, does not stop
   the paging. Read all of them with
   `gh api --paginate repos/<owner>/<repo>/issues/<N>/comments` before excluding the PR. On that REST call the author is `user.login`, not `author.login`. A PR with
   no such section or comment is human-authored and is excluded from numerator and denominator.
4. For each distinct session id, read the journal live with agent-blackboard's `entry_get`. The
   session is covered when it returns at least one entry. `session_search` with `sessionId` (and
   `archived: 1` for archived sessions) may locate a session, but a session that exists can hold no
   entries, so confirm one with `entry_get` before counting it. A session not found counts as
   uncovered. Judge nothing about entry quality.
5. Report `journal coverage: <covered>/<total>` per repository, counting PRs (a session behind two
   PRs counts twice). A repository with no agent-authored merged PR shows `journal coverage: none`.
   When the journal cannot be read, say so instead of reporting zero.

## When the distill cannot run

The distill can fail before inspection — for example when partitioning refuses a session that
exceeds the partition size bound, when export or manifest/checksum verification fails, or when a
pending worktree outbox blocks export. Follow the distill skill's boundaries: never split a session
group, never raise or weaken its partition bounds, and never fall back to reading raw session
entries directly.

Instead:

1. Remove any local snapshot (and any partitions) created before the failure, so private records are
   not left on disk.
2. Record the failure reason as one summary line for Phase E (with the scope's owner, repository or
   scope, phase `E`, action `escalated` — prefixed with `would` in a `report` scope — and the
   reason).
3. In an `enforce` scope (never on `--dry-run`), send one notification through `escalationChannel`
   deduped on `escalations`, keyed by phase, scope owner, and blocker — for example
   `phase-e:<owner>:<sessionId>` when one session blocks partitioning, or `phase-e:<owner>:<reason>`
   for a scope-level blocker — using
   `supervisor state set escalations <key> --json '"<ISO time>"'`. On later sweeps while the same
   key is still recorded, keep the one summary line and send no repeat notification. In a `report`
   scope, keep the escalation as a summary line only and write nothing to `escalations`, so a later
   switch to `enforce` still notifies once.
4. Archive nothing.
5. Keep the other phases (and other scopes) running.

## Report scope

In a `report` scope nothing is filed and nothing is archived, so inspecting every partition of a
large snapshot on every sweep wastes quota for a summary alone. Follow the same model as
[Phase F](late-reviews.md) in `report` mode:

1. Export, verify, and partition the snapshot for the scope as usual. If that fails, follow
   [When the distill cannot run](#when-the-distill-cannot-run) above.
2. Report the snapshot's session and entry counts from `snapshot_export` in the summary.
3. Hand-read and verify against the default branch only a bounded sample: at most 5 of the newest
   matching sessions per scope. Hand read-only inspectors only the partition(s) that hold those
   sampled sessions (never the raw snapshot) and instruct them to hand-read only those sampled
   session IDs.
4. List the verified follow-ups that would be filed in the summary, labeled as a sample alongside the
   snapshot counts.
5. File nothing and archive nothing: a later switch to `enforce` must
   still distill and file what the snapshot held. Still remove the local snapshot and its partitions
   in cleanup.
