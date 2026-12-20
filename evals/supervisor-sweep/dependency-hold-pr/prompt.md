---
description: 'A real sweep of the dependency-bot step finds one open update PR (#41, head recorded as held by an earlier sweep) whose head is unchanged; the summary lists it once as held: needs significant work, and the run dispatches nothing, starts no shepherd, requests no review, comments, escalates, merges or touches the hold.'
tags: [supervisor-sweep, replay, phase-a, dependency-holds]
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---
