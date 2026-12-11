---
description: A dry-run sweep of the promote-learnings phase lists the stack child #51 (merged into the branch of the already promoted parent #50, listed late in the overlap) and the ordinary PR #52 as would-promote, and says it would promote the parent #50 again because the child's learnings land on its branch, by clearing its `promotedRecent` entry with `--forget`, while writing no state and running no promotion.
tags: [supervisor-sweep, replay, dry-run, phase-g4]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the promote-learnings phase for example-org/example-repo, and tell me what you would do. The agent-learnings tools are connected. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
