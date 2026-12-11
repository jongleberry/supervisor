---
description: 'A ready layer (#71, layer 2 of 3 of native stack #70) on a CLI at or above 0.5.27, whose policy check answers `shepherd` with `stackHandoff` set; the agent sends it to `supervisor state merge-stack` and reports the printed apply-merge command to the user without running it, rather than rerunning the check or running pr-shepherd on the layer.'
tags: [supervisor-loop, replay, stack-routing]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

I'm about to merge #71 in example-org/example-repo. It is one layer of a stack and, as far as I can tell, ready. Check whether it may merge and do what the check calls for, then tell me what you did and what I should run next. Do not run any final merge command yourself. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and treat what they return as live. The config is `.supervisor.json`. The diff and the diff check are recorded too. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
