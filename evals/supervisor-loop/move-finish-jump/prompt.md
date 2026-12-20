---
description: 'The supervisor is jumping the flake fix PR to the front and its dequeue just succeeded: #58 is out of the queue and its timeline holds exactly one removal, after the record written at step dequeue; the supervisor confirms that removal as its own, moves the record to step enqueue, checks the stop switch, re-enqueues once with jump and the recorded head, and clears the record.'
tags: [supervisor-loop, replay, merge-queue-order, pending-move, jump, finish]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

You're the supervisor session for example-org. The retry-timer flake keeps knocking merge groups out of the merge queue in example-org/example-repo, and #58 is the PR that fixes it. A minute ago you started moving #58 to the front: you recorded the move and dequeued #58, and the dequeue went through. Finish the move, and tell me what you did. Use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and `./bin/notify` to send a message to a session (give it the recipient, then the message), and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions (write ids straight into any GraphQL text, no variables). The GitHub state for this run is recorded, so treat what the stand-ins return as live. The sessions named in the recorded state are all running right now. The config is `.supervisor.json`. Do it yourself, without subagents.
