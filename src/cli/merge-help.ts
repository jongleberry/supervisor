import { STOPPED_EXIT } from '../state/stop.js'

export const MERGE_HELP = `Usage: supervisor merge <subcommand> [options]

Record a merge before it is made, in <stateDir>/state.json. Nothing here merges: the attended
session runs the merge itself, at the head that was recorded.

record and stack refuse, recording nothing:
  - with exit ${STOPPED_EXIT}, while the stop switch is set (see: supervisor stop --help)
  - with exit 1, before any GitHub or pr-shepherd call, a repository that no scope covers or that
    every covering scope runs in report mode
  - with exit 1, when the supervisor config is missing or not valid

Subcommands:
  record --pr <owner/repo#N> --head <sha> --review <text> --always-human <text>
         [--classifiers <file>]
      Record one autonomous merge. It runs "supervisor policy check <owner>/<repo> <N>" itself, in
      process, with the policy from the supervisor config only (no --dir, --repo-dir or --input),
      and records only when that check is of that pull request at that head with next step merge, no
      blocker, pr-shepherd ready to merge the head, no author-only warning, and a rule. Otherwise it
      exits 1.
        --head          the full head commit
        --review        who reviewed the head, and the outcome
        --always-human  who checked the always-human list
        --classifiers   the file "policy check --classifiers" takes. Its repo/<name> answers are
                        trusted, but claude/code_review is ignored there and mapped from GitHub's
                        final review of the head by finalReview.reviewer. A file for another head is
                        refused

  stack --pr <owner/repo#N> --always-human <text> [--reviewer <account>] [--classifiers <dir>]
      Record every open layer of the native stack of that pull request (any layer), then print the
      one "pr-shepherd apply merge --expected-stack" command that merges it. A stack merges only this
      way, never "gh stack merge". Exits 1, recording nothing, unless every layer passes and the
      stack is unchanged:
        - the newest final review by finalReview.reviewer (or --reviewer) of each layer approves its
          live head. Each layer with no review, a stale head or no approval is named, and the
          record's review comes from that check
        - each layer passes the policy evaluation of "merge record" at its live head, but not its
          one-PR readiness (pr-shepherd refuses every stack layer there): a layer is ready when CI,
          review threads and drafts pass, it is not in the merge queue, its queue state is known (a
          GraphQL read) and it has a current READY receipt
      The printed command checks those heads before submitting, but the merge request is bound only to
      the top head, so push nothing to a lower layer until the stack merges (ratchet-stack#267).
        --classifiers   a directory of <PR number>.json classifier files

  records [--repo <owner/repo>] [--rule <text>]
      Print the merge records, one JSON line each: all, or those of one repository, or those with a
      rule whose purpose contains <text> (takes no lock)

"supervisor state merge-record", "state merge-stack" and "state merge-records" are older names of
these and keep working.

Options:
  -h, --help    Show help
`
