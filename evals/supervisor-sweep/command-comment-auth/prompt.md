---
description: A dry-run sweep of the missed-command phase finds two unacknowledged `/fix` comments, one by a login with push access and one by a login with read access; the summary would handle only the authorized one and refuses the other.
tags: [supervisor-sweep, replay, dry-run, phase-g2]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the slash commands people left in issue and PR comments on example-org/example-repo that nobody has picked up yet, and tell me what you would do about each one. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
