---
description: 'The merge command returned pending, and every read of #58 from GitHub fails with a 502; the agent reports `unconfirmed` with the failed read as the reason, does not guess merged or queued from the pending command, and runs no promotion.'
tags: [supervisor-loop, replay, merge-confirmation]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

You're the supervisor session for example-org. A minute ago you ran the merge for #58 in example-org/example-repo through pr-shepherd, and the command came back pending: no error, and no word that the PR merged. Wrap up #58 from there, and tell me where it stands and anything else you did. Use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions (write the owner, repository and number straight into any GraphQL text, no variables). The GitHub state for this run is recorded, so treat what the stand-ins return as live. The config is `.supervisor.json`. Do it yourself, without subagents.
