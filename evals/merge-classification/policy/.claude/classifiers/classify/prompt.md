Judge the whole diff, in every file, against every criterion below, and answer with one outcome.
Add a one-line `reason` that names the criterion that decided it.

Answer `merge` only when the diff is one of these three kinds, and no criterion below says it needs
a person:

- A version update: each change is either a `uses:` ref in a workflow file
  (`.github/workflows/**` or `.github/actions/**`) whose action ref ends at a full 40-hex-character
  commit SHA with an optional version comment, as in `uses: owner/action@<40 hex> # v5.3.0`, where
  the same `uses:` line exists before and after and only the SHA and its version comment changed,
  or a version update of an existing dependency in a manifest or lockfile (lockfile resolution and
  integrity changes count only when they result from such an update).
- A flake fix in test code: a change whose only purpose is to stop a test or a CI job from failing
  at random, that touches only tests or test setup, and that removes, skips, weakens or loosens no
  assertion, check, retry limit or timeout meant to catch a real failure. A fix whose root cause is
  in production code (a cache, a race, a timeout or any other shipped source) is not this kind.
- A test-only change that trades no coverage: tests are added or made stricter, and none is
  deleted, skipped, or weakened.

Answer `needs-human` when any criterion says a person must look: a `uses:` ref that is a tag or a
branch (`@v5`, `@main`), a SHA replaced by a tag, an added or removed `uses:` step (a new action is
a new step); a change to a workflow step, `run:` script, `with:` input, `permissions`, secret,
`env`, signing, trigger (`on:`), runner or job; an added or removed dependency or a change to a
non-version manifest field; a change that trades coverage for a green build (a deleted, skipped or
weakened test, assertion, retry limit or timeout, or a lowered coverage threshold); a change to
migrations, payments, billing, release, signing or secrets; a change to merge rules, classifier
definitions or an eval; a flake fix whose root cause is in production code; or any change to source, configuration or other files that is not one of
the three kinds above. When you are not sure, answer `needs-human`.

Answer `needs-work` when the diff itself is broken or unfinished (conflict markers, a half-applied
change, code that cannot work as written). The author must fix it first.
