import { hostname } from 'node:os'
import { parseArgs } from 'node:util'
import { collectSessionIds, primarySession } from '../pr/session-ids.js'
import { FLAG } from '../state/context.js'
import type { CliIo } from './run.js'

export const SESSION_IDS_HELP = `Usage: supervisor session-ids [--json]

Prints every id this shell's agent session has, read from its own environment:
  claude-local, claude-cloud   CLAUDE_CODE_SESSION_ID, CLAUDE_CODE_BRIDGE_SESSION_ID
  codex-thread                 CODEX_THREAD_ID
  agy-conversation             ANTIGRAVITY_CONVERSATION_ID
  grok-session                 GROK_SESSION_ID
  herdr-pane, herdr-workspace  HERDR_PANE_ID, HERDR_WORKSPACE_ID
  machine                      SUPERVISOR_MACHINE, else the short hostname (only with a herdr pane,
                               because pane ids repeat across machines)
Run it through the shell, not from memory: a /clear or resume changes the harness ids, and each
shell command sees the current ones. Pass the result to pr_create and pr_update: "session" as
provenance.session and "ids" as provenance.ids. It exits 0 even when no id is set.

Options:
  --json        Print {"session": <id or null>, "ids": {<kind>: <id>}}
  -h, --help    Show help
`

export async function runSessionIds(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(SESSION_IDS_HELP)
    return 0
  }
  let json: boolean
  try {
    const { values } = parseArgs({ args, options: { json: FLAG } })
    json = values.json === true
  } catch (error) {
    io.stderr(`supervisor session-ids: ${(error as Error).message}\n${SESSION_IDS_HELP}`)
    return 2
  }
  const ids = collectSessionIds(io.env, hostname())
  if (json) {
    io.stdout(`${JSON.stringify({ session: primarySession(ids), ids })}\n`)
  } else {
    const lines = Object.entries(ids).map(([kind, value]) => `${kind}=${value}`)
    io.stdout(lines.length > 0 ? `${lines.join('\n')}\n` : 'No session ids are set.\n')
  }
  return 0
}
