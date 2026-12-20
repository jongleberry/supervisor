---
description: 'A real sweep of the dependency-bot step finds a failed Dependabot update job (run 7002) that retries run 7001 on the same target version (2.0.0) an earlier sweep held; the summary lists the update once as held: needs significant work, and the run dispatches nothing, escalates nothing and neither removes nor rewrites the hold.'
tags: [supervisor-sweep, replay, phase-a, dependency-holds]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---
