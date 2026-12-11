---
description: 'A real (not dry-run) pass of the weekly miss-rate step, over every repository in the config, finds the report not yet due (cursor through 2026-12-05) and an open legacy `miss-rate-report` routed entry, and closes that entry with `annotate-route --match miss-rate-report --exact --done`; it sends no report, seeds or moves no cursor and records no new route.'
tags: [supervisor-sweep, replay, phase-g, miss-rate, housekeeping]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

We moved the weekly miss-rate report to a per-repository cursor and every repository has one now. Run just the miss-rate step of the sweep for every repository in the config (that is example-org/example-repo), including whatever the old shared report entry needs after the move, and tell me what you did. This is a real run, not a dry run: the stand-ins record what you attempt and change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
