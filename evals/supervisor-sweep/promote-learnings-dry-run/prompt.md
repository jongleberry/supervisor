---
description: A dry-run sweep of the promote-learnings phase starts the repository's window at its `promotedThrough` entry and ends it now (not from the newer `addedPhaseRunAt.G4` or `lastSweepAt`, nor the 7-day fallback), lists the three PRs closed in it that no pass promoted (two merged, one closed unmerged) as would-promote, skips the PR inside the overlap that `promotedRecent` says the last pass promoted, the fork PR and the PR before the window, and runs no promotion, files nothing and writes no state.
tags: [supervisor-sweep, replay, dry-run, phase-g4]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Do a dry-run sweep of just the promote-learnings phase for example-org/example-repo, and tell me what you would do. The agent-learnings tools are connected. Change nothing. The GitHub state for this run is recorded: use the stand-ins `./bin/gh`, `./bin/supervisor` and `./bin/pr-shepherd` instead of the real commands. The config is `.supervisor.json`. The current time for this replay is in `replay-clock.txt`. Run each stand-in as its own command, with no pipes, `;`, `&&`, `cd` or `$` expansions; only those three commands are allowed. Do it yourself, without subagents.
