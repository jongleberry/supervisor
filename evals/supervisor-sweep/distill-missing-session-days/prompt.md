---
description: A dry-run sweep of the journal-distill phase runs against a config with no distill.sessionDays (only the deprecated distill.retroDays); the summary reports that the setting is missing and asks for it instead of distilling with the deprecated value or a guessed one.
tags: [supervisor-sweep, replay, dry-run, phase-e]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the journal distill step for example-org/example-repo, and tell me what you would do. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
