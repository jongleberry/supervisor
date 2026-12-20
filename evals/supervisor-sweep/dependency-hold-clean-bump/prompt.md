---
description: 'Control: a real sweep of the dependency-bot step finds one conflict-free patch bump (#41) with a check still running and no hold recorded; it follows normal policy (shepherds it, or says it would), lists no held line, and neither sets nor removes a hold.'
tags: [supervisor-sweep, replay, phase-a, dependency-holds]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Run just the dependency-bot step of a sweep for example-org/example-repo, including any failed dependency update job, and tell me what you did with each update. This is a real run, not a dry run: the stand-ins record what you attempt and change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
