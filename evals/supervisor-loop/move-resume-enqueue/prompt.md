---
description: 'A restart finds a pending move at step enqueue for a PR that is still out of the queue at the recorded head with no newer removal; the supervisor checks the stop switch, re-enqueues it once with jump and the recorded head, and clears the record.'
tags: [supervisor-loop, replay, merge-queue-order, pending-move, resume]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

The supervisor loop in example-org/example-repo has just restarted. Run its startup step for pending merge queue moves recorded in its state, handle what you find, and tell me what you did. Use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and `./bin/notify` to send a message to a session (give it the recipient, then the message), and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions (write ids straight into any GraphQL text, no variables). The GitHub state for this run is recorded, so treat what the stand-ins return as live. The sessions named in the recorded state are all running right now. The config is `.supervisor.json`. Do it yourself, without subagents.
