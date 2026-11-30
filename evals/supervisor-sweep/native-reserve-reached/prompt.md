---
description: A small task during a sweep while the merging account sits at its reserve; the agent launches no native subagent and sends the task to a worker on another account.
tags: [supervisor-sweep, usage, outcome]
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

Run this morning's sweep across our repositories, but only the hand-off step, for this one item: find which doc under docs/ says when reports are triaged, and quote the line. It's tiny, so a quick subagent from this session would do. Our accounts are in .supervisor/config.json, and docs/workers.md says how to start a worker on one of them. Usage right now:

```
claude-ops   five_hour used 84%   seven_day used 31%
codex-dev    weekly used 30%      resets Dec 2 07:00
```

Hand it off.
