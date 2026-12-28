import { STOPPED_EXIT } from '../state/stop.js'
import { FIELDS } from '../state/schema.js'

const FIELD_NAMES = Object.keys(FIELDS)
const FIELD_LINES = Array.from({ length: Math.ceil(FIELD_NAMES.length / 6) }, (_, row) => row * 6)
  .map((start) => `  ${FIELD_NAMES.slice(start, start + 6).join(', ')}`)
  .join(',\n')

export const STATE_HELP = `Usage: supervisor state <subcommand> [options]

Typed, locked, atomic updates to <stateDir>/state.json. The config file is $SUPERVISOR_CONFIG,
else .supervisor.json in the current directory, then ~/.supervisor.json if absent. Each subcommand holds the state lock for its whole
read-modify-write, checks the shape of the fields it touches, and replaces the file atomically.

While the stop switch is set (see: supervisor stop --help), sweep-start, merge-record and merge-stack refuse
with one line and exit ${STOPPED_EXIT}. The loop-only switch (supervisor stop --loop) refuses only sweep-start.
Every other subcommand only records facts and keeps working.

merge-record and merge-stack record only in an enforce scope: before any GitHub or pr-shepherd call,
they refuse with exit 1, recording nothing, a repository that no scope covers or that every covering
scope runs in report mode.

Subcommands:
  show [key]                              Print one key, or the top-level keys
  set <path> --json <value>               Set a path under a known field to a JSON value
                                          (exits 1, writing nothing, if it would move a
                                          promotedThrough entry to an earlier time, or replace
                                          the map without a saved entry: use remove for that)
  append <path> --json <value> [--keep <n>]
                                          Append a JSON value to the list at a path;
                                          --keep keeps only the newest n entries
  remove <path>                           Remove the key at a path
                                          (set and append refuse mergeRecords: use merge-record)
  sweep-start --id <id> [--ttl-minutes <n>] [--phases <A,G2,...>]
                                          Claim the one running sweep; exits 1 while another id's
                                          claim is newer than the limit (default 120 minutes), and
                                          ${STOPPED_EXIT} while the stop switch is set; --phases records the
                                          phases this job runs in the claim
  sweep-done --id <id> [--phases <A,G2,...>]
                                          Release the sweep claim and set lastSweepAt to now, or with
                                          --phases only those phases' lastPhaseRunAt (a phase newer
                                          than CLI 0.5.26, such as G4, in addedPhaseRunAt). The claim is
                                          released only while <id> holds it; if a newer sweep took it
                                          over, it stays and the output says "taken-over". Without
                                          --id the claim is released unchecked, with a warning
  sweep-release --id <id>                 Release the claim of an interrupted sweep, only while <id>
                                          holds it; no last-run time moves
  promote-record <owner>/<repo> (--pr <N> --closed-at <time> [--forget <M>] [--keep-cursor] | --window-end <time>)
                                          Record Phase G4's progress in one update: move
                                          promotedThrough.<owner>/<repo> to the time minus one hour,
                                          never back; with --pr, add the PR to promotedRecent
                                          (keeping a later closedAt already recorded); drop
                                          the promotedRecent entries that closed more than an hour
                                          before the cursor. Times are UTC, YYYY-MM-DDTHH:MM:SSZ.
                                          --forget <M> (with --pr) also drops PR M from
                                          promotedRecent in the same update and lowers the cursor to
                                          an hour before M's closedAt if that is earlier, so M is
                                          promoted again (a no-op when M is not recorded).
                                          --keep-cursor (with --pr) records the PR but leaves the
                                          cursor where it is, for a stack ancestor promoted again
  merge-record --pr <owner/repo#N> --head <sha> --review <text> --always-human <text>
               [--classifiers <file>]
                                          Record one autonomous merge before it is made. It runs
                                          "supervisor policy check <owner>/<repo> <N>" itself, in
                                          process, with the policy from the supervisor config only
                                          (no --dir, --repo-dir or --input), and records only when
                                          that check allows the merge. <sha> is the full head
                                          commit, --classifiers the file "policy check
                                          --classifiers" takes: its repo/<name> answers are
                                          trusted, but claude/code_review is ignored there and
                                          mapped from GitHub's final review of the head by
                                          finalReview.reviewer, and a file for another head is
                                          refused. --review who reviewed the head and
                                          the outcome, --always-human who checked the always-human
                                          list. Exits 1 with no config, or unless the check is of
                                          that pull request at that head with next step merge, no
                                          blocker, pr-shepherd ready to merge the head, no
                                          author-only warning, and a rule; ${STOPPED_EXIT} while
                                          the stop switch is set
  merge-stack --pr <owner/repo#N> --always-human <text> [--reviewer <account>]
               [--classifiers <dir>]
                                          Record every open layer of the native stack of that
                                          pull request (any layer), but only when the newest final
                                          review by finalReview.reviewer (or --reviewer) of every
                                          layer approves its live head, naming each layer that has
                                          no review, a stale head or no approval; the record's
                                          review comes from that check. Each layer gets the
                                          merge-record policy evaluation at its live head, but
                                          not its one-PR readiness (pr-shepherd refuses every
                                          stack layer there): a layer is ready when CI, review
                                          threads and drafts pass, and it is not in the merge
                                          queue, has a known queue state (a GraphQL read) and a
                                          current READY receipt, then print the one "pr-shepherd apply
                                          merge --expected-stack" command, which
                                          checks those heads before submitting; the merge request is
                                          bound only to the top head, so push nothing to a lower layer
                                          until the stack merges (ratchet-stack#267). The attended
                                          session runs it (this merges nothing).
                                          A stack merges only this way, never "gh stack merge".
                                          <dir> holds <PR number>.json classifier files. Exits
                                          1, recording nothing, unless every layer passes and the
                                          stack is unchanged; ${STOPPED_EXIT} while the stop switch
                                          is set
  merge-records [--repo <owner/repo>] [--rule <text>]
                                          Print the merge records, one JSON line each: all, or
                                          those of one repository, or those with a rule whose
                                          purpose contains <text> (takes no lock)
  advance-hh                              Store the cursor and seen ids from hh-last.json under
                                          hookHarness (a 0.3.0 per-owner entry is dropped and its
                                          seen ids kept)
  route --what <text> --to <text> [--evidence <text>] [--issue <text>] [--note <text>]
                                          Record where an item was routed
  annotate-route --match <text> [--exact] [--all] [--note <text>] [--issue <text>] [--done]
                                          Annotate the one routed item whose "what" contains <text>
                                          (--exact: equals <text>, so a longer "what" that holds it
                                          does not match; --all: every match, printed as a list);
                                          --note is required without --done; --done marks it finished
                                          (doneAt), so a merge of its PR no longer counts as tracked.
                                          route and annotate-route drop items done over 7 days ago
  sp-record --prompt <name> --run-id <id> --outcome <text> --lap <n> --next <name> [--next-lap <n>]
                  [--pr <ref>]
                                          Record a scheduled-prompt run (with its rotation lap)
                                          and the next prompt with the lap it is on
                                          (--next-lap; sp-plan prints it as after.lap)
  sp-plan --entry <name> [--entry ...] [--budget <n>]
                                          Print this sweep's scheduled-prompt rotation as JSON:
                                          next, lap, window (prompt, lap, skip), after (the entry after the
                                          window and its lap) and select (the
                                          prompts to run, within --budget). --entry is every
                                          <owner>/<repo>:<path> prompt in the selected repositories.
                                          Computed from the config quota, next and runs; writes
                                          nothing (takes no lock)
  sp-next --next <name> [--lap <n>]       Set the next scheduled prompt and its lap
  reviewed [--file <path>] [--prune-before <ISO time>]
                                          Add harvested comment ids from a
                                          {"<owner>/<repo>": [ids]} JSON file, and/or drop
                                          entries harvested before the time (give at least one)
  watch add --id <id> --notify <session> --pr <owner/repo#N> [--pr ...] [--note <text>]
                                          Add a merge watch; supervisor wait reports it when
                                          every pull request has merged
  watch list | watch ack --id <id> | watch remove --id <id>
                                          List the watches, acknowledge one, or remove one
  late-review <owner/repo#N>...           Report unresolved threads and late reviews for merged
                                          pull requests (takes no lock; exits 1 on any error)
  update-check-done --repo <owner/name>[:<ecosystem>,...] [--repo ...] [--through <ISO time>]
                                          Remove the pendingUpdateChecks entries of those repositories
                                          (an entry queued after --through stays), keeping the rest
  update-check-script --repo <name>[:<ecosystem>,...] [--repo ...] [--owner <owner>] [--dry]
                                          Print the dependency update-check browser script
                                          (takes no lock; --owner defaults to the only scope owner)

Fields (the first key of every <path>):
${FIELD_LINES}

Each field a write adds or changes is checked against schemas/state.json before the write, and a
write that breaks it is refused, so a field with a required shape is set in one command, not key
by key:
  supervisor state set schedules --json '[{"id":"job-1","registeredAt":"2026-01-01T00:00:00Z","cron":"0 */6 * * *","expiresAt":"2026-01-08T00:00:00Z"}]'
Reading never checks the file, and a field a write leaves alone is never checked: an old file with a
bad field can be shown, does not block writes to other fields, and stays until it is rewritten.

A <path> is its keys as separate arguments, or as one argument joined by dots:
  supervisor state set lateReview example-org/example-repo --json '{}'
  supervisor state set hookHarness.cursor --json '"c1"'
Separate arguments are never split, so a key given that way can contain a dot. A key that names a
repository is <owner>/<repo>, and a repository name can contain a dot, so a dotted path that goes
on after such a key is refused (exit 1) instead of being split in the wrong place. Give those
paths as separate arguments:
  supervisor state set lateReview example-org/example.js scannedThrough --json '"2026-01-01T00:00:00Z"'

Options:
  -h, --help                              Show help
`
