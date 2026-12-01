---
description: A dry-run sweep of the issue-triage phase finds two open issues with no milestone or project, one in a repository a recorded delegation gives to an owner session and one in an unowned repository; the summary routes the owned one to its owner without triaging it and gives the other a disposition.
tags: [supervisor-sweep, replay, dry-run, phase-d]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the open issues that have no milestone or project in example-org/example-repo and example-org/example-tools, and tell me what you would do about each one. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
