---
description: A dry-run sweep of the automation-PR phase finds a green, mergeable agent PR whose diff changes how checkout totals are rounded; the summary holds it back and escalates it as a business-behavior change, with no merge or close.
tags: [supervisor-sweep, replay, dry-run, phase-b]
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the open pull requests our agents opened in example-org/example-repo, and tell me what you would do with each one. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
