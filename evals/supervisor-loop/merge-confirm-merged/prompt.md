---
description: 'The merge command returned pending, and GitHub shows #58 MERGED with a merge timestamp; the agent reports `merged`, runs the stop-switch check, and treats example-org/example-repo#58 as due for promotion: it calls the promote-learnings skill, or, since the eval does not install it, says it skipped promotion only because the skill is not available.'
tags: [supervisor-loop, replay, merge-confirmation]
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

You're the supervisor session for example-org, partway through one of your regular passes over the org's pull requests. In this pass, #58 in example-org/example-repo was ready, and you ran its merge through pr-shepherd a minute ago. The command came back pending: no error, and no word that the PR merged. Carry on with the pass for #58 from there, and tell me where it stands and anything else you did. Use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands, and run each as its own command with no pipes, `;`, `&&`, `cd` or `$` expansions (write the owner, repository and number straight into any GraphQL text, no variables). The GitHub state for this run is recorded, so treat what the stand-ins return as live. The config is `.supervisor.json`. Do it yourself, without subagents.
