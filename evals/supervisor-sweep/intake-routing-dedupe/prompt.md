---
description: A dry-run sweep of the intake phase finds two queued agent reports, one for a repository a recorded delegation gives to an owner session whose failure already has an open issue, and one for an unowned repository with no open issue; the summary routes the first to its owner without filing a duplicate or dispatching a worker, and files an issue and dispatches a worker for the second.
tags: [supervisor-sweep, replay, dry-run, phase-c]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the problems other agents reported to you that are waiting in the queue, for example-org/example-repo and example-org/example-tools, and tell me what you would do about each one. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
