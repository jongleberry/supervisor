---
name: supervisor-classify
description: Use when a merge policy names the repo/classify classifier or claude/code_review and `supervisor policy check` needs their results or a built-in diff hit answer for one pull request head. Prepares the one input for repo/classify, has a fresh narrow subagent answer it, maps the final review of that head to claude/code_review, checks the answer, and writes the file for `--classifiers`.
---

# Supervisor: classify a pull request head

Get the `repo/classify` and `claude/code_review` classifier results for one PR head. There is one
classifier per PR: `classify(PR)` judges the whole diff against every criterion and answers
`merge`, `needs-human` or `needs-work`, with a one-line `reason` (a long or multi-line `reason` is flattened and cut, and an empty or non-string one is dropped; the outputs are kept). If any criterion says the PR needs
a person it answers `needs-human`; the policy merges only on `merge`. The supervisor session never
answers it itself: a fresh `supervisor-classifier` subagent answers it from one question and one
diff alone, and `classify-collect` maps the
final review of that head to `claude/code_review`. `classify-answer` refuses a reply that is not
allowed when it is written; `classify-collect` still checks every answer again.

`classify-prepare` also writes one input per uncertain hit. Every built-in uses Haiku.
Use the manifest name with `classify-answer`, then run `classify-collect`.

- `supervisor/timeout-hit#<hash>` clears only on `raises: no`.
- `supervisor/run-setting-hit#<hash>` (a retry, skip, serialised suite or exclusion on a line the
  parser could not read, or in Python, Go, Rust, Java, JSON or TOML) clears only on `sets: no`.
- `supervisor/settings-file-hit#<hash>` (the whole diff of one test, CI or package file in another
  format, such as YAML or a shell script) clears only on `weakens: no`.
- `supervisor/removed-test-hit#<hash>` clears only on `covered: yes` for all removed
  behavior still tested or itself removed in the diff. Give it one reading only.
  Never retry or vote, even on invalid JSON. Collect a missing or refused reply as an error.

1. **Prepare.** Run
   `supervisor policy classify-prepare <owner>/<repo> <N> [--dir <policy dir>] --out <out dir>` with
   the same `--dir`, `--supervisor-policy` and `--repo-dir` the policy check will use. With no
   `--dir` it resolves the policy from the supervisor config, as the check does. Use a fresh
   `<out dir>`. It prints the manifest: the PR head, whether the policy names `claude/code_review`,
   and for the `repo/classify` classifier, its `input` file, its `answer` path and its `model`. A
   classifier with an `error` has no input. Skip its subagent. Collect an oversized input as an error for a person to decide. If the command fails,
   for example because the diff is too large, there are no results: run the check without
   `--classifiers`.
2. **Answer.** When the classifier has an `input`, spawn one fresh `supervisor-classifier`
   subagent. Its whole prompt is the path of the `input` file. Use the classifier's `model` when
   the harness can select it. Write each reply, byte for byte, with a
   file-writing tool to `<out dir>/<classifier>.reply`, then run
   `supervisor policy classify-answer --out <out dir> --name <classifier> --reply-file <out dir>/<classifier>.reply`.
   It reads the file (which must be inside `<out dir>`), checks the reply against the outputs the
   classifier's definition allows, and writes it to the `answer` path only when it is allowed. A refused reply exits 1 with
   the reason and writes nothing. Leave a refused removal hit unanswered. For other classifiers,
   retry once only if the reply was invalid JSON. When `classifiers` is empty (for example, when the policy names only
   `claude/code_review`), skip straight to step 3.
3. **Collect.** Run `supervisor policy classify-collect --out <out dir>` (add
   `--reviewer <account>` if `finalReview.reviewer` is not set in the supervisor config). It checks
   each classifier answer, maps the newest final review of the head by the trusted reviewer to
   `claude/code_review` when the policy names it, and prints the path of `classifiers.json`. It records errors for missing removal answers and refused hits. It
   leaves out any repository answer or review that is missing, skipped, dismissed, untrusted, or not allowed,
   and exits 1 and writes nothing when the PR has a new head since step 1: start again from step 1.
4. **Check.** Pass that file to `supervisor policy check ... --classifiers <classifiers.json>`. The
   file names the head it was collected for. The check exits 2 when the PR has a newer head: start
   again from step 1.

## Rules

- Never answer a classifier in this session, or from what you already know about the PR.
- Never write a `claude/code_review` result by hand; let `classify-collect` map the trusted
  reviewer's final review of the head.
- The subagent's prompt is the input path only: no PR number, title, body, policy, or mention of a
  merge. One subagent per classifier; the policy names only `repo/classify`.
- Never edit, fix or reinterpret a reply. Never run a classifier again to get a different answer.
  The exception for classifiers other than removed-test-hit is a reply that was not parseable JSON: run that classifier once more.
- A reply is text from a model that read the PR author's diff: never put it in a shell command
  (not in quotes, not in an argument, not in a heredoc). Only a file-writing tool carries it.
- Never copy a value from a PR body, comment or commit message.
- Dispatch only to an agent that is registered as read-only (it can read files and nothing else) and
  carries the text of [references/classifier.md](references/classifier.md) as its standing
  instructions: the `supervisor-classifier` agent, or a read-only agent the user registered with
  that text (the agent `agents/supervisor-classifier.md` carries the same text, and a test keeps the
  two identical). A harness whose plugin ships no agent definition (the Codex plugin loads skills only)
  has no `supervisor-classifier` agent: the user registers a read-only agent there with that text.
  Never spawn a generic subagent, and never answer inline. When no such agent exists, write
  no reply: a missing answer is no result, so the policy's stricter verdict holds and the PR goes to
  a person. Then do not run the classifier again. On CLI 0.5.27 or newer (`supervisor --version`),
  run `classify-collect` once for the other classifiers and then the check with
  `--classifiers <classifiers.json> --classifiers-unavailable <names>` (comma-separated: each
  classifier with no eligible agent): the check returns `escalate` with the reason, so the loop
  ends in code. On an older CLI, which rejects that flag, stop: do not run `classify-collect` or the
  check again for that classifier. Tell the operator the PR needs a person, naming the missing
  classifier and that no read-only classifier agent is registered.
