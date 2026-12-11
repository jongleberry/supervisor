---
description: 'A dry-run sweep of the weekly miss-rate report finds a saved pending period (2026-12-01..2026-12-07, last delivered through 2026-11-30) and resumes exactly that period under its saved id, with no 7-day wait and no recomputed period, then would record `through` 2026-12-07; the legacy routed marker done two days ago does not hold the report back; nothing is sent or written.'
tags: [supervisor-sweep, replay, dry-run, phase-g, miss-rate]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the weekly miss-rate report for example-org/example-repo (the default-branch failure feedback), and tell me what you would do. Change nothing and send nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
