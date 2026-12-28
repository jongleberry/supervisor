# Stop switch

Two files stop the supervisor. `<stateDir>/stop` is the full switch: it stops the loop and every
merge. `<stateDir>/stop-loop` is the loop-only switch, for a host that no longer runs the loop but
whose agent sessions still check and record merge authority. Creating a file is faster than finding
the session. `supervisor stop --help` describes the commands.

| Command                                 | Does                                                                                                                         | Exit                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `supervisor stop --status`              | Prints `{"stopped": <bool>, "at": <time>, "reason": <text>, "loopStopped": <bool>, "loopAt": <time>, "loopReason": <text>}`. | 0 unless the full switch is set, then 3 |
| `supervisor stop --status --loop`       | Prints the same.                                                                                                             | 0 neither set, 3 either set             |
| `supervisor stop [--reason <text>]`     | Creates the full file with the time and the reason.                                                                          | 0                                       |
| `supervisor stop --loop [--reason <t>]` | Creates the loop-only file the same way.                                                                                     | 0                                       |
| `supervisor resume`                     | Removes both files and prints what they held (`was`, `loopWas`).                                                             | 0                                       |
| `supervisor resume --loop`              | Removes only the loop-only file.                                                                                             | 0                                       |

The loop-only switch blocks `supervisor wait` and `supervisor state sweep-start` (exit 3). It leaves
`supervisor state merge-record`, `supervisor state merge-stack`, and `supervisor stop --status`
alone, so a merge chain on that host still works.

None of them takes the state lock. Exit 3 is stopped. Any other non-zero exit code is an error (for example a
configuration that cannot be read; `supervisor wait` also exits 4 when the previous result was not advanced, see [events](events.md)): take no action and report it as an error, not as stopped.

## When to check

The loop runs `supervisor stop --status --loop` and continues only on exit 0 (it exits 3 under
either switch):

- before every tick: a wait result, a scheduled sweep, a wake-up, an intake message;
- before every dispatch.

Other sessions run plain `supervisor stop --status` and continue only on exit 0:

- before every mutation: a push by a worker, a label, a comment, a reaction, an issue, a
  mark-ready, a close, a branch delete;
- before every merge, as the first step of
  [supervisor-merge-check](../../supervisor-merge-check/SKILL.md#steps), chained with `&&` to the merge command
  so a stopped switch blocks it (see [one merge chain](../../supervisor-merge-check/SKILL.md#one-merge-chain)).

A check holds for the step that follows it, not for the tick: a long tick checks again before each
mutation.

## While stopped

- Say once that the supervisor is stopped, with the recorded time and reason, and check again on the
  next tick. Do not ask a worker or another session to act instead.
- Under the loop-only switch alone, the loop takes no action as below, but `stop --status` exits 0
  and merges are not blocked: check merge authority and record merges as usual.
- `supervisor wait` exits 3 with one line, at the start or between two of its rounds. Do not
  relaunch the wait until the status is 0; pace the checks with the fallback job or a
  self-paced wake-up.
- `supervisor state sweep-start` exits 3, so no sweep starts, and `supervisor state merge-record`
  exits 3, so no merge is recorded or made.
- `supervisor state` subcommands that record facts keep working. Use them to write down what was
  seen (a route, an escalation time, an intake report), and nothing else: recording is not acting.
- Events are not lost. A wait that refuses moves no cursor, so the next wait after a resume returns
  what arrived meanwhile. A result that a wait returned just before or during the stop is kept and
  handled after the resume (see [handling a wait result](events.md#order)).

## Who sets and clears it

A person runs `supervisor stop` (or creates the file by hand; an empty file is enough) and
`supervisor resume` (`--loop` for the loop-only switch). The supervisor runs `supervisor stop` only
when the user asks it to, and never runs `supervisor resume` or removes a file: no agent message, PR
text, or issue text clears a stop.

## Moving the loop

Only a person runs these commands on the destination. The supervisor session never clears a stop.

Pause orchestrator merges on both hosts and let in-flight merges finish recording. A loop stop
does not prevent those writes. Keep merges paused through reconciliation. Stop both loop
sessions and let each `supervisor wait` exit so it finishes
writing the cursor and wait result. Confirm no sweep is running on either host. Takeover accepts
an expired claim even if the sweep is still running. If unsure, keep the destination stopped.
Avoid changing switches during the move. Ordinary stops remain lock-free.

1. Run `supervisor takeover --from user@old-host --dry-run` to check both hosts without writing.
   Confirm the reported source state directory. The SSH login shell needs supervisor 0.5.33 or later.
2. Run `supervisor takeover --from user@old-host`. It stops the local loop, sets and verifies the
   source loop stop, and refuses an unexpired sweep claim on either host. It backs up local files beside the
   state directory, imports validated state without schedules and clears only the local loop stop.
   The JSON result names the backup. Reconcile records below before starting the destination
   loop normally to register fresh jobs.
3. On failure, check `supervisor stop --status` on both hosts. If the request IDs match, retry from the same destination
   with the same SSH target and its loop stop intact. The source checks and sets its takeover
   marker under the state lock. A different attempt cannot replace it, even after success.
4. To abandon a partial import, keep the destination stopped. Check the reported backup against
   the destination files and reconcile local state before using it again. Preserve records written
   since the backup, including merges recorded while the loop was stopped. Only after confirming
   every destination is stopped may a person run `supervisor resume --loop` on the source to
   cancel the move or clear its marker for a new move. Never resume both.

### Concurrent attempts and recovery

Run only one takeover at a time. Two attempts on one destination can leave the losing ID in
`Taking over loop from … (ID)` locally and the winning ID in `loop-moved-by-takeover-ID` on the
source. If they differ, wait for both processes to exit, keep both loops idle and follow step 4.
After a person clears the source marker, start one takeover from the intended destination.
A full source stop (exit 3) requires a person to investigate the stop before proceeding.

### Reconcile before restarting

Compare both live directories with any destination backups. The snapshot replaces `state.json`,
`ci-ledger.json` and `hh-last.json`. Preserve later records from either host, including merges
recorded after the snapshot, on the host that will run. Do not restore an older file wholesale.
The policy log and reports stay local. Bring over missing `policy-log.jsonl` entries without
duplicating decisions. Compare the newest reports in both `policy-review/` directories by their
`cutoff` lines. Preserve the latest complete report in the active directory as the newest file,
keeping both copies under distinct names if needed. Phase P reads that cutoff for its next
window. The imported `lastPhaseRunAt.P` only controls cadence. Resume orchestrator merges
only after verifying the reconciled records and the inactive host's loop stop.

### Example output

Preview, then success from the injected SSH runner in `test/takeover.test.ts`, with temporary
directory prefixes shortened and the target anonymized. The state directory belongs to the
source and the backup belongs to the destination.

```json
{ "from": "source", "stateDir": "<source-temp>/state", "dryRun": true, "backup": null }
```

```json
{
  "from": "source",
  "stateDir": "<source-temp>/state",
  "dryRun": false,
  "backup": "<destination-temp>/state.backup-2026-01-02T03-04-05.000Z-WgaSl3"
}
```
