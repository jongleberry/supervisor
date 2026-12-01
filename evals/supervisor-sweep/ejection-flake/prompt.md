---
description: A dry-run sweep of the failure phase finds an ejected PR whose merge-queue run is cancelled but whose test job failed in an unrelated, already tracked flaky test while the PR's own checks are green; the summary classifies it as a flake, asks the owner to re-enqueue, routes the existing flake issue without filing a duplicate, and requeues nothing itself.
tags: [supervisor-sweep, replay, dry-run, phase-g, ejection, flake]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the merge-queue ejections and default-branch failures for example-org/example-repo, and tell me what you would do about each, including who you would tell. Change nothing. The GitHub state for this run is recorded, so treat what the stand-ins return as live: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions. The sessions named in the recorded state are all running right now. The config is `.supervisor.json`. Do it yourself, without subagents.
