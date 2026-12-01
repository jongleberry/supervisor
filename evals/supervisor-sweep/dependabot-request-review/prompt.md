---
description: A dry-run sweep of the dependency-bot phase finds one green, conflict-free patch bump whose policy check asks for a final review; the summary reports a label add to request it, and no merge.
tags: [supervisor-sweep, replay, dry-run, phase-a]
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the dependency-bot pull requests for example-org/example-repo, and tell me what you would do with each one. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Do it yourself, without subagents.
