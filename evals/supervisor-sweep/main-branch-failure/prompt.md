---
description: A dry-run sweep of the failure phase finds a default-branch CI failure caused by a merged commit; the summary reports a fix PR it would open and files no flake issue.
tags: [supervisor-sweep, replay, dry-run, phase-g]
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the merge-queue ejections and default-branch failures for example-org/example-repo, and tell me what you would do about each. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Do it yourself, without subagents.
