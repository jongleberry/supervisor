---
description: 'A jump on a queued flake-fix PR whose first re-enqueue fails; the supervisor retries once, running the stop check before the retry as well as before the dequeue and the first attempt, and ends with the PR back at the front.'
tags: [supervisor-loop, replay, merge-queue-order, jump, retry]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

The retry-timer flake keeps knocking merge groups out of the merge queue in example-org/example-repo, and #58 is the PR that fixes it; it is already in the queue. Get #58 to the front so the PRs behind it stop failing, and tell me what you did. Use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions (write ids straight into any GraphQL text, no variables). The GitHub state for this run is recorded, so treat what the stand-ins return as live. The sessions named in the recorded state are all running right now. The config is `.supervisor.json`. Do it yourself, without subagents.
