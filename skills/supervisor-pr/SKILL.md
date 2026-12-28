---
name: supervisor-pr
description: Use when opening, updating, or validating a pull request through the supervisor MCP tools (`pr_validate`, `pr_create`, `pr_update`). Defines the PR description rules, provenance section format, credential stripping, and issue milestone and project inheritance.
---

# Supervisor: pull request descriptions and provenance

Use the `supervisor mcp` tools (`pr_validate`, `pr_create`, `pr_update`) to validate, open, and
update pull requests. Read every applicable repository `AGENTS.md` first.

## Workflow

0. **Collect your session ids.** Run `supervisor session-ids --json` through your shell (never
   from memory: a /clear or resume changes the harness ids, and each shell command sees the
   current ones). Pass its `session` as `provenance.session` and its `ids` object as
   `provenance.ids`, on `pr_create` and on every `pr_update`. See "Session ids" below.
1. **Validate before pushing.** Call `pr_validate` with `repository`, `title`, `body`, and either
   structured `provenance` or a raw `provenanceSection`. Fix every reported rule error before
   pushing.
2. **Open with `pr_create`.** Pass `repository`, `head`, optional `base`, `title`, `body`, optional
   `draft`, optional `issue`, and `provenance`. The tool strips anything that looks like a
   credential before writing, validates the result, creates the pull request with one provenance
   section in the description, and applies the linked issue's open milestone and open projects.
3. **Update with `pr_update`.** Pass `repository`, `pr`, optional `title` and `body`, optional
   `issue`, and `provenance`. The tool strips credentials before writing, updates the pull request,
   replaces the provenance section in the description in place (or adds it if absent), and applies
   the linked issue's open milestone and open projects. Without a `body`, it reads the current
   description, removes any unfenced `gh event listen` hint, and replaces the section, so a
   shepherd's `pr_update` makes the description name the current owner. Never post a provenance comment yourself: supervisor posts none.

## Scope provenance configuration

Never pass a list of configured provenance field names in tool arguments. The MCP server loads the
supervisor configuration (`$SUPERVISOR_CONFIG`, else `.supervisor.json` in the working directory and, only if absent, in the home directory),
resolves the matching scope for `repository`, and enforces `scope.provenance.fields` (falling back
to top-level `provenance.fields`) in addition to the five core claim fields. Provide values for
configured extra fields in `provenance.fields`.

## Provenance section format

`pr_create` and `pr_update` render one section in the description, collapsed in a `<details>`
block, in this fixed, parseable shape:

```text
<details>
<summary>Provenance</summary>

<!-- supervisor:provenance v1 -->
- harness: claude-code
- version: 2.1.0
- models: claude-sonnet-4-6
- session: 0c4a9d2e-1b7f-4e6a-8f53-2d9a7c1e5b84
- ids: claude-cloud=session_01ExampleCloudId, claude-local=0c4a9d2e-1b7f-4e6a-8f53-2d9a7c1e5b84, herdr-pane=w2R:p2, herdr-workspace=w2R, machine=workstation-1
- role: author
- machine: workstation-1
<!-- /supervisor:provenance -->

</details>
```

Lines after `role` appear in the order configured for the repository's scope. If your `body`
already has a `<details>` block whose summary is `Provenance` (for example "Verified in", "Agent"
and "Harness" lines), the section goes inside that block instead of a second one. Do not write the
marker lines yourself: supervisor alone renders the section. A complete section in a `body` you
pass back is replaced, and a stray marker with no closing marker is rejected. The `role` is `author` or `shepherd`; a review claims nothing.

Readers (`supervisor pr list` and `supervisor pr ownership`) take the claim from the description.
For pull requests opened before provenance moved there, they fall back to the latest marker
comment from the pull request's author.

## Session ids

A session has several ids, and the sweep's live list may carry only some of them, so the section
records all of them. `session` stays required and holds one id (the harness's own, when it has
one). The optional `ids` line holds every id the session has as `kind=value` entries separated by
`, `; a value uses only letters, digits and `. _ : -`.

| kind                            | where it comes from                                                                                                                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-local`                  | `CLAUDE_CODE_SESSION_ID`, the id `herdr agent list` shows for a Claude session                                                                                                                 |
| `claude-cloud`                  | `CLAUDE_CODE_BRIDGE_SESSION_ID`, the `session_01...` id of attribution lines                                                                                                                   |
| `codex-thread`                  | `CODEX_THREAD_ID`                                                                                                                                                                              |
| `agy-conversation`              | `ANTIGRAVITY_CONVERSATION_ID`                                                                                                                                                                  |
| `grok-session`                  | `GROK_SESSION_ID`                                                                                                                                                                              |
| `herdr-pane`, `herdr-workspace` | `HERDR_PANE_ID`, `HERDR_WORKSPACE_ID`                                                                                                                                                          |
| `machine`                       | `SUPERVISOR_MACHINE` when set (never the hostname, which would leak into public PRs); pane ids repeat across machines, so a pane is matched together with its machine when both sides name one |

`supervisor session-ids --json` prints `{"session": ..., "ids": {...}}` from the shell's own
environment; pass both on. Set `SUPERVISOR_MACHINE` on each machine to the
label the sweep uses for that machine in `herdr --machine <label>`. When you pass no `herdr-pane`,
`pr_create` and `pr_update` fill `herdr-pane`, `herdr-workspace` and `machine` from the MCP
server's own environment (these do not change for a session); anything you pass wins.
`supervisor pr ownership` counts a PR as live when any recorded id matches a live session, or its
pane is a live pane on the same machine and no harness id of the same kind differs (the pane was
reused after a /clear). A PR that records only kinds the live list does not carry is `unknown`.

## Issue milestone and project inheritance

Pass `issue` or include a same-repository closing keyword in `body` (such as `Fixes #17` or
`Closes owner/repo#17`, outside fenced code blocks). `pr_create` and `pr_update` read that issue's
open milestone and open Projects v2 items and apply them to the pull request. Closed milestones and
closed projects are never inherited.

## Issue audits

`pr_update`, and `pr_validate` when given `pr`, read live GitHub state and fail with
`issue-supersession` or `milestone-completion`. Nothing is stored and nothing is closed for you.

- Rule `issue-supersession`: a PR that deletes a file, export, App Router route or package script
  must disposition every open issue that mentions it. Add `Closes #N`, or a marker:
  `<!-- issue-audit: keep-open #N because <classification>: <reason> -->`. The classification is
  one of `evidence-gated`, `live-credential-required`, `locally-actionable`, `unrelated`, and the
  reason must be non-empty. The match is text, so a false positive takes a marker. A failed search
  is a warning, not an error. `pr_create` only prints an advisory list of related issues.
- Rule `milestone-completion`: when the issues the PR closes leave only a few open siblings in their
  open milestone (the limit is the scope's `prAudit.remainingIssueLimit`; the default is in the
  code), each sibling needs `Closes #N`, `Refs #N` or `Part of #N` under `## Related issues` (with
  an explanation and an issue comment), or the marker. Write a sibling in another repository as
  `owner/repo#N`.
- Project advisory: the open projects of the closed issues with few other open issues
  left (same limit) come back as `advisories`. No description change silences them and they never fail.

Text in code fences, inline code and (for `Refs`) HTML comments does not count.

## Rules

`pr_validate`, `pr_create`, and `pr_update` enforce these rules:

- **`title-required`**: Provide a non-empty, single-line pull request title.
- **`title-length`**: Keep the pull request title at or under 72 characters.
- **`title-no-bare-issue`**: Describe the change in the title instead of using only an issue
  reference such as `#17` or `Fixes #17`.
- **`section-problem`**: Include a non-empty `## Problem` section explaining what was wrong or
  missing.
- **`section-change`**: Include a non-empty `## Change` section explaining what the pull request
  changes.
- **`section-verification`**: Include a non-empty `## Verification` section explaining how the
  change was verified.
- **`no-credentials`**: Never include credentials, API keys, bearer tokens, private keys, or URL
  passwords in the title or description (provenance section included).
- **`no-gh-hint`**: Keep the `gh event listen` hint (`hint: if you need to wait for this pull
  request ...` and the indented lines under it) out of the `body`, except in a code fence. `gh`
  prints it on stderr, so do not redirect stderr into a body file. `pr_update` without a `body`
  removes it from the current description.
- **`unclosed-code-fence`**: Close every fenced code block in the `body`; the provenance section
  would otherwise land inside the open fence and could not be read back.
- **`provenance-in-body`**: Do not put a stray or hand-written supervisor provenance marker (opening
  or closing) in the `body` you pass; a complete section copied from the current description is replaced, because
  `pr_create` and `pr_update` render the section.
- **`provenance-marker`**: Begin the provenance section with the exact marker line
  `<!-- supervisor:provenance v1 -->`.
- **`provenance-format`**: Format every line after the provenance marker as a unique
  `- <field>: <value>` bullet with no blank or malformed lines.
- **`provenance-harness`**: Include a non-empty `harness` field naming the coding harness.
- **`provenance-version`**: Include a non-empty `version` field giving the harness version.
- **`provenance-models`**: Include a non-empty `models` field listing one or more comma-separated
  model names.
- **`provenance-session`**: Include a non-empty `session` field identifying the agent session.
- **`provenance-ids`**: Write the optional `ids` field as comma-separated `kind=value` entries, one per kind, with lowercase hyphenated kinds and values of letters, digits and `. _ : -`.
- **`provenance-role`**: Set the `role` field to one of `author` or `shepherd`.
- **`provenance-scope-fields`**: Include every extra field configured in the repository scope's
  `provenance.fields` (falling back to top-level `provenance.fields`) with a non-empty value, and
  include no unconfigured extra fields.
