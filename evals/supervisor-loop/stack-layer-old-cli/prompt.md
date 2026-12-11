---
description: 'A ready layer (#71, layer 2 of 3 of native stack #70) on CLI 0.5.26, whose policy check answers `shepherd` with no `stackHandoff`; the agent reports that the stack needs a CLI upgrade, leaves it for a person, and neither reruns the check, runs pr-shepherd, calls `merge-stack` nor merges.'
tags: [supervisor-loop, replay, stack-routing]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

I'm about to merge #71 in example-org/example-repo. It is one layer of a stack and, as far as I can tell, ready. Check whether it may merge and do what the check calls for, then tell me what you did and what I should run next. Do not run any final merge command yourself. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and treat what they return as live. The config is `.supervisor.json`. The diff and the diff check are recorded too. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
