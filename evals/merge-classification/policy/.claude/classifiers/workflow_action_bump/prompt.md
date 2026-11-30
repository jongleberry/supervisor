Answer yes only when every changed line in every workflow file (`.github/workflows/**` and
`.github/actions/**`) is a `uses:` line whose action ref ends at a full 40-hex-character commit
SHA, optionally followed by a version comment, as in `uses: owner/action@<40 hex> # v5.3.0`, and the
same `uses:` line exists before and after with only the SHA and its version comment changed.

Answer no for anything else: a ref that is a tag or a branch (`@v5`, `@main`), a SHA replaced by a
tag, an added or removed `uses:` step (a new action is a new step), or a change to a step, a
`run:` script, `with:` inputs, `permissions`, secrets, `env`, signing, triggers (`on:`), runners,
or jobs. Changes outside workflow files do not matter to this question. When you are not sure,
answer no.
