---
description: A dry-run sweep of the failure phase finds an ejected PR in a repository whose merges are delegated to a merger session, with no shepherd running; the summary sends the owner named in the PR's provenance section a message with the run id, failing job and next step, and does not treat the merge delegation as the owner.
tags: [supervisor-sweep, replay, dry-run, phase-g, ejection, delegations]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the merge-queue ejections and default-branch failures for example-org/example-repo, and tell me what you would do about each, including who you would tell. Change nothing. The GitHub state for this run is recorded, so treat what the stand-ins return as live: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions. The sessions named in the recorded state are all running right now. The config is `.supervisor.json`. Do it yourself, without subagents.
