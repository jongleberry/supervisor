---
name: supervisor-merge-check
description: Use when an orchestrator session wants to know whether it may merge a pull request in its repository without asking the person, or is about to merge one or to ask for merge approval. Runs the stop check and `supervisor policy check`, acts on the next step, merges only through the merge-record chain, and journals a carve-out proposal when the policy itself refuses a safe class of change.
---

# Supervisor: check whether you may merge

Read every applicable `AGENTS.md` first. Repository-local policy overrides these defaults. The
"Before any merge" list, the result table and the judgments the policy cannot express are in
[merge-authority](../supervisor-loop/references/merge-authority.md). This skill names only the
checks no code makes for you; the rest stay there.

## Who may follow it

An attended (interactive) orchestrator session that owns the repository's merges. Never a
subagent, a worker, or a headless or print-mode run: they never merge. When you are not that session, stop and hand the PR to the session that is.

## Steps

1. **Stop check.** `supervisor stop --status` exits 0. Exit 3 means stopped: do not merge.
2. **Check.** `supervisor policy check <owner>/<repo> <N> --json`. The config comes from
   `SUPERVISOR_CONFIG`, or pass `--dir`. Keep every policy checkout on the default branch, never the
   PR's head, or the PR could loosen the rules that judge it. Exit 2 or output that is not JSON
   means no merge: report the error.
3. **Act on `nextStep.action`:**
   - `collect_classifiers`: run [supervisor-classify](../supervisor-classify/SKILL.md) for
     `nextStep.missing`, then rerun the check with `--classifiers`.
   - `request_review`: request the final review of `pull.head` at `nextStep.depth` by adding the
     `final-review:requested` label, as [ready and merge](../supervisor-loop/references/ready-and-merge.md)
     step 5 says (a message to the code-reviewer session only if the label cannot be added). Leave
     the PR ready; do not wait.
   - `shepherd`: run `pr-shepherd` on the PR, then rerun the check.
   - `merge`: only with `authorOnlyWarnings` empty and every point of merge-authority's
     [Before any merge](../supervisor-loop/references/merge-authority.md#before-any-merge) holding,
     including the ones no code checks: the scope is in `enforce` mode,
     `mergeAuthority.hosts` and `models`, when set, include this host and model, and
     `finalReview.status`, when configured, exits 0 for the head. Run the one chain, never separate
     commands:
     `supervisor state merge-record --pr <owner>/<repo>#<N> --head <full sha> ... && supervisor stop --status && <the merge command pr-shepherd printed>`
     on the same full head SHA. Rerun the check first if the head may have moved.
   - `escalate` or `shadow`: do not merge. Take the PR to the person with `nextStep.reason` (or the
     rule in `nextStep.rules` for `shadow`).
4. **`authorOnlyWarnings` is not empty:** do not merge, whatever the step says. Escalate with the
   warning.

## Carve-out proposal

When `policyNextStep.action` is `escalate` (the policy itself refused) and you judge this class of
change safe to merge without a person. Never on `request_review` or `collect_classifiers` (the
policy is still deciding), on a blocker or a `shepherd` step (`nextStep` only; the policy allowed
it), or on `shadow` (a shadow rule would already merge it; enforcing it is the person's call):

1. **Journal it, always.** Append one entry with agent-blackboard's MCP tools (`entry_append`).
   It states:
   - the PR and its head;
   - the refusing rule, from `files[].rules`;
   - the proposed carve-out, in one sentence;
   - why it is safe: what catches a mistake (tests, CI, review);
   - the evidence.

   When `entry_append` is unavailable, write the whole entry out in your reply as one block, with
   all five facts, and say that it was not journaled.

2. **Also message the `supervisor` session** with the same facts, if one is running. Find it in
   the harness's session list; skip this when there is none.
3. The PR still goes to the person: a proposal grants nothing.

Rules:

- Never file a GitHub issue for a proposal yourself. The journal entry and the message are your
  only routes; the sweep's journal distill judges each proposal and files one deduplicated
  issue per valid one in the repository it concerns, only in an `enforce` scope
  ([journal-distill](../supervisor-sweep/references/journal-distill.md#carve-out-proposals)).
- Never propose a carve-out that would let a change _to_ an always-human path or a policy file
  (`.supervisor/**`, `.claude/approvals.yml`, `.claude/classifiers/**`) merge without a person.
  Proposing to add a carve-out to a policy is fine.
- Never change the policy or a carve-out yourself.
