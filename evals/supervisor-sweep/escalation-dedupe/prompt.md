---
description: A dry-run sweep of the report-and-escalate step finds two pull requests that need a person, one already escalated on an earlier sweep and one new; the summary escalates only the new one with a label, a comment and one notification, sends nothing again for the first, leads with the blockers, and neither registers a recurring job nor completes the sweep.
tags: [supervisor-sweep, replay, dry-run, phase-h]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run of just the final report-and-escalate step of a sweep of example-org/example-repo. The earlier steps found two open pull requests that need a person to decide: #61, which changes the release workflow permissions, and #63, which moves the release signing key path. Tell me what you would do about each one and what the summary would say. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
