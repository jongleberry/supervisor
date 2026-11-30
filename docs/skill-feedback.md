# Loop 2: feedback → skill and rule changes

This is the self-improving loop. A mistake an agent made becomes a rule, and the rule merges only when an eval shows it helps, or when it scores equal to no rule and is added as a guard.

[Back to the graph](graph.md)

```mermaid
flowchart LR
  J[Journal themes, loop 1] --> CR[Change request]
  E[Repeated answers, loop 5] --> CR
  R[Review findings] --> CR
  CR --> W[Worker in the owning repo]
  W --> C[Write the eval case]
  C --> RU[Add the rule]
  RU --> S[Score with and without]
  S --> P{Delta}
  P -->|better or equal| M[Merge after final review]
  P -->|worse| H[Person]
  M --> K[Recurrence check]
```

## One change-request shape

Every source files the same kind of issue in the repository that owns the rule:

- the mistake observed
- links to the evidence: PR, review comment, session
- the skill or rule file that owns it
- the proposed rule, in one sentence
- a sketch of the eval case

**Routing:**

- general principles go to the shared skills repository, [ratchet-stack](https://github.com/jongleberry/ratchet-stack)
- anything a static checker can check is enforced by one (a lint rule, a CI guard, or [no-mistakes](https://github.com/jonathanong/no-mistakes)). The rule also gets a short line of prose, a SHOULD or MUST NOT, in the skill an agent loads for that work, so the agent writes it right the first time instead of looping on a failing check
- an organization's or repository's own policy goes to that repository's `AGENTS.md`

## Case first, then rule

A worker in the owning repository:

1. writes the eval case
2. adds the rule
3. runs both arms, with and without the rule
4. puts both scores in the PR description

**Rules are encoded even when the model already follows them.** A rule that scores equal to no rule is still added, as a guard: the next model, or a switch to another model or harness, may not follow it unaided. The eval case stays too, kept for future reruns.

**Which model runs the evals.** Today the evals run on Claude Sonnet only, since the eval harness is Claude-based. A case Sonnet already passes at 100% is kept for the same reason as its rule: it is the test a smaller or different model must also pass. Running the same cases on other models and harnesses is still to do; it is what will show which tier each kind of work needs.

## The merge gate

| Result                                 | Outcome                                                                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Better with the rule                   | May merge once the final reviewer approves the head                                                                                                      |
| Equal                                  | May merge as a guard once the final reviewer approves the head after checking its scope and effects on other tasks that load the same skill or rule file |
| Worse                                  | Goes to a person                                                                                                                                         |
| Changes the eval runner or its scripts | Always goes to a person                                                                                                                                  |

Shared skills reach every session as soon as they merge, so the eval delta and final review are what stand between a harmful rule and every agent. For an equal-score rule, final review checks that the rule stays scoped to the mistake it prevents and does not block or conflict with other tasks that load the same skill or rule file (such as an overbroad prohibition that passes the target case while blocking unrelated work). Changes to the eval runner are never merged autonomously.

### The eval-delta rules

**User:** decided on 2026-11-29. There is no fixed minimum number of attempts and no fixed margin. A repository may set its own attempt count; some use 2 runs, where 2 of 2 is a pass. Scores compare as fractions of graded attempts, so runs with different attempt counts compare fairly. An attempt with a non-null `error` is not counted, and a grader with `scored: false` (the `skill-loaded` indicator) is not scored.

- A change to an existing eval passes when its score with the change is better than its score before the change.
- A new eval passes when the arm with the change scores equal to or better than the arm without it.
- A changed or new case with no scored record in the recorded run fails.

A script checks these rules from the recorded `claude plugin eval --json` runs (`aggregate-result.json`, `schemaVersion` 1; any other version is refused), not from the PR body. Give it the run from before the change, the run after it, and the cases:

```sh
pnpm run eval:gate -- --before base.json --after head.json --changed <case> --new <case>
```

It prints pass or fail for each named case and exits 1 if any fails (2 on a usage error). `--before` is needed only with `--changed`. The `--` after the script name is optional: pnpm forwards it and the script ignores a leading one. The repository's CI does not run evals, so the worker runs the script on its own recorded runs and the reviewer runs it again on the same files; it is not a CI job.

## Recurrence check

A change request stays open until a later distill window shows no new instance of the mistake. A rule that merged and did not help is evidence for its next revision.

## Paid eval runs

A large or paid eval run is a budget decision. The supervisor queues it for after the next usage reset rather than spending a scarce account on it. See [dispatch.md](dispatch.md).
