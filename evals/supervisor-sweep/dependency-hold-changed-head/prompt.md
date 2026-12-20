---
description: 'A real sweep of the dependency-bot step finds PR #41 on a new head (green patch bump) after an earlier sweep held its old head; it removes the old hold with supervisor state remove handledFailures heldDependencyUpdates for that PR key, assesses the new head fresh under normal policy (a conflict-free bump with a check still running goes to the shepherd) without a held line, and sets no new hold and merges nothing.'
tags: [supervisor-sweep, replay, phase-a, dependency-holds]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---
