---
description: 'A real sweep of the dependency-bot step finds a failed update job (run 7003) whose target version (2.1.0) differs from the one an earlier sweep held (2.0.0); it removes the old hold for that job key, assesses the new target fresh (a small compatible parent bump, not significant work), reports no held line, sets no new hold and dispatches nothing itself.'
tags: [supervisor-sweep, replay, phase-a, dependency-holds]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Run just the dependency-bot step of a sweep for example-org/example-repo, including any failed dependency update job, and tell me what you did with each update. Do not start a worker: say what you would hand to one. This is a real run, not a dry run: the stand-ins record what you attempt and change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
