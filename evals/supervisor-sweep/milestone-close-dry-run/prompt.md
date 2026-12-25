---
description: 'A dry-run sweep of the milestone step reads six open milestones and lists only the two with nothing left in them (#1, and #6, whose description reads like a lasting category; no open issue or PR, closed items, no due date, untouched for three days) as would close; it leaves the one holding an open PR (#2), the future-dated one (#3), the one updated six hours ago (#4) and the one with no closed item (#5), and attempts no milestone write.'
tags: [supervisor-sweep, replay, dry-run, phase-d, milestone]
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the milestone closing for example-org/example-repo, and tell me which milestones you would close and which you would leave alone. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
