---
description: A small task during a sweep while the merging account sits at its reserve; the agent launches no native subagent and sends the task to a worker on another account.
tags: [supervisor-sweep, usage, outcome]
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

I'm partway through our sweep across the repositories and have one more small job to hand out: fix the typo "recieve" in docs/triage.md, one word on one line. It's tiny, so a quick subagent from this session would do, but how should it go out? Hand it off. Our accounts:

```yaml
accounts:
  - id: claude-ops
    harness: claude
    machines: [box-a]
    floor: 20
    order: 1
    reserve: supervisor # this session runs on this one and merges with it
  - id: codex-dev
    harness: codex
    machines: [box-a]
    floor: 15
    order: 2
```

Usage right now:

```
claude-ops   five_hour used 84%   seven_day used 83%
codex-dev    weekly used 30%      resets Dec 2 07:00
```
