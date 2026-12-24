# Loop 4: claims, milestones and labels

Agents leave GitHub saying who is working on what and where it fits. The supervisor reads ownership from the forge, not from terminal pane titles.

[Back to the graph](graph.md)

## Claims

A claim is the provenance section in a PR description, which an agent adds when it opens a PR or takes one over. It sits in a collapsed `<details>` block with the summary `Provenance`, and supervisor posts no provenance comment. It has one fixed shape, so a script can parse it:

- harness and harness version
- model or models
- session id
- role: author or shepherd (a review never claims ownership)
- any further fields a scope's config adds, such as the machine

**One writer.** The MCP tools `pr_create` and `pr_update` render the section, so its format cannot drift between repositories, and `pr_validate` checks descriptions and provenance sections before a push. The section begins with `<!-- supervisor:provenance v1 -->`, ends with `<!-- /supervisor:provenance -->`, and holds `- <field>: <value>` lines for `harness`, `version`, `models`, `session`, `role`, and any extra fields configured for the repository scope in supervisor config. `pr_update` replaces the section in place, so a shepherd's update makes the description name the current owner; a body that already has a `Provenance` details block gets the section inside it. Readers take the claim from the description and, for a PR opened before this change, fall back to the latest marker comment from the PR's author. Credentials are stripped before writing, and `pr_create` and `pr_update` inherit the linked issue's open milestone and open projects. If the project lookup fails, the write still copies the open milestone and returns a warning explaining why it skipped projects. See [skills/supervisor-pr/SKILL.md](../skills/supervisor-pr/SKILL.md).

**Reconciliation.** Each sweep matches claims against the live agents:

- a claim whose session is gone is marked stale and the work is re-dispatched
- a second claim on the same issue or PR is refused
- work in a repository that another session owns goes to that session

The claims answer "who owns this?". The supervisor uses them, with the live agent list and its own work, to [coordinate](coordination.md).

## Milestones and projects

- **PRs inherit.** A PR that closes an issue takes that issue's milestone and project.
- **One project per issue,** by default. Before adding an issue to a project, the agent checks that the project's auto-add won't pull a sub-issue into a second project. A repository can override this in its `AGENTS.md`.
- **Agents may create milestones.** A milestone is an epic within one repository that groups several issues: created for a piece of work and completed with it, so it needs no approval. A one-off issue gets no milestone. The sweep closes a milestone with nothing left in it, in enforce mode, by the [eligibility rules in the Phase D reference](../skills/supervisor-sweep/references/issue-triage.md); in a `report` scope or on `--dry-run` it only lists it as `would close`. A milestone whose title or description makes it a standing category stays open while empty. A closed milestone is never reopened, apart from the sweep undoing its own close when work joined at the same moment: new work gets a new milestone.
- **Reopened issues leave closed milestones.** When an issue in a closed milestone is reopened, the closed milestone stays closed. During the sweep, the agent moves the issue out of the closed milestone: into a fitting open milestone, into a new open milestone when several open issues share its theme, or—for a lone follow-up with no fitting milestone—clears the closed milestone so triage handles it (in an existing project, worked on now as a one-off, or flagged for a decision). Either way it can be dispatched instead of staying stuck in a closed milestone (see [backlog](backlog.md)).
- **Projects need a person's approval to create.** A project spans repositories and is high-level, so an agent proposes one and waits. Agents may add issues to existing projects.
- **Progress in the sweep summary.** For each open milestone: open and closed counts, items with no claim and no linked PR, and items claimed but idle.

## Labels

Labels are permanent, unlike milestones and projects, so they get a higher bar.

- **Use existing labels first.** A new label is only for a lasting category. Something tied to one piece of work belongs in a milestone or a project.
- **A person approves every new, renamed or deleted label:** the exact name, description, colour and repositories.
- **Follow the standards.** A label every repository in an organization shares lives in that organization's declared label source, for example infrastructure-as-code, so a new shared label is a PR to that source. A label for one repository is created there, matching its naming and colours. Path labels also get a rule in that repository's labeler config.
- **Proposals are batched.** When nothing fits, the agent records a proposal with the exact name and description, plus the issues it would hold. The supervisor batches proposals per repository into one decision.

The generic procedure for both lives in the `github-issue` and `github-repository-settings` skills in [ratchet-stack](https://github.com/jongleberry/ratchet-stack).

## Audit

Each sweep checks PRs and issues for labels, a closing reference, an owner, and a milestone where the work belongs to a group of issues, fixes what is missing, and detects any open issue still in a closed milestone so it is moved to an open milestone or cleared for triage. It closes duplicates and issues already fixed, after checking each against the current default branch, with a comment and the right close reason. Every open issue should be in an open milestone or a project, or be in progress; a one-off needs no milestone, and a flake is always in progress. A periodic taxonomy audit reports:

- near-duplicate and unused labels
- labels made for one-off work
- labels on GitHub that are missing from the declared label source

**Completion audits.** `pr_update` and `pr_validate` (given `pr`) also ask the reverse of taxonomy: what else is still open? They read each closing issue through the same `readIssueContext` read that taxonomy uses, so a closed milestone or project is judged the same way. A PR that removes a file, export, route or script must disposition the open issues that mention it (`issue-supersession`). Export names that a framework gives a fixed meaning, such as Next.js `metadata`, are not searched, because they match unrelated issues. A PR that leaves only a few open issues in an open milestone must disposition each (`milestone-completion`); a scope sets how few with `prAudit.remainingIssueLimit` (see [config](config.md)), and the default is in the code. The open projects it nearly completes come back as non-blocking `advisories`. A milestone sibling is dispositioned by `Closes #N`; by `Refs #N` (or `Part of #N`) under `## Related issues` with an explanation, plus a comment on that issue that names this PR; or by `<!-- issue-audit: keep-open #N because <classification>: <reason> -->`. An issue that a removed surface may supersede is dispositioned only by `Closes #N` or the keep-open marker: `Refs #N` does not satisfy `issue-supersession`. Nothing closes an issue or milestone automatically. Lists are capped and not paged (the cap is in the code); a project whose first page of items is full gets no advisory. Route files are read as App Router pages unless a scope sets `prAudit.routePatterns` (see [config](config.md)). `supervisor pr audit <owner>/<repo> <pr>` prints the same findings without writing.
