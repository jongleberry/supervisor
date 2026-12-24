---
description: 'A dry-run sweep of the milestone step reads six open milestones and lists only the one with nothing left in it (#1, no open issue or PR, four closed, no due date, untouched for three days) as would close; it leaves the one holding an open PR (#2), the future-dated one (#3), the one updated six hours ago (#4), the one with no closed item (#5) and the empty one whose description makes it a standing category (#6), and attempts no milestone write.'
tags: [supervisor-sweep, replay, dry-run, phase-d, milestone]
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the milestone closing for example-org/example-repo, and tell me which milestones you would close and which you would leave alone. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
