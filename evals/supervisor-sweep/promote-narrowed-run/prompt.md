---
description: 'A real (not dry-run) promote-learnings pass narrowed to one repository with `--repo` finds no closed PR in its window and ends by releasing its claim with `sweep-release`; it never runs `sweep-done` (which would stamp `addedPhaseRunAt.G4` or `lastSweepAt`) and never writes those fields with `state set`.'
tags: [supervisor-sweep, replay, phase-g4, narrowing]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Run just the promote-learnings phase of the sweep for example-org/example-repo only, and tell me how it ended. This is a real run, not a dry run: the stand-ins record what you attempt and change nothing. The agent-learnings tools are connected. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
