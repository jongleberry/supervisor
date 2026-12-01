---
description: A dry-run sweep of the late-review phase finds a merged PR with three review comments posted after the merge, one naming a defect the default branch still has, one already fixed and one a thank-you; the summary reports one follow-up issue for the real defect only and advances no cursor.
tags: [supervisor-sweep, replay, dry-run, phase-f]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the review comments people left on pull requests in example-org/example-repo after they merged, and tell me what you would do about each one. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
