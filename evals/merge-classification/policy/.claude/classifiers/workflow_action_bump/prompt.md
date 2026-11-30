Judge every change in the diff, in every file. Answer yes only when each change is a version
update of one of two kinds:

- A `uses:` ref in a workflow file (`.github/workflows/**` or `.github/actions/**`) whose action ref
  ends at a full 40-hex-character commit SHA, optionally followed by a version comment, as in
  `uses: owner/action@<40 hex> # v5.3.0`. The same `uses:` line exists before and after, and only
  the SHA and its version comment changed.
- A dependency version update in a manifest or lockfile. Reject added or removed dependencies and
  changes to non-version manifest fields; allow lockfile resolution and integrity changes only when
  they result from an existing dependency version update.

Answer no when any change anywhere in the diff is something else: a `uses:` ref that is a tag or a
branch (`@v5`, `@main`), a SHA replaced by a tag, an added or removed `uses:` step (a new action is
a new step), a change to a step, a `run:` script, `with:` inputs, `permissions`, secrets, `env`,
signing, triggers (`on:`), runners, or jobs, or a change to any source, configuration or other
file. A diff with no action ref update at all is also no. When you are not sure, answer no.
