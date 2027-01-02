import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { isObject } from '../lib/json.js'
import type { PrCreateArgs, PrUpdateArgs, PrValidateArgs } from '../pr/args.js'
import { createPullRequest } from '../pr/create-pull.js'
import type { PrDeps } from '../pr/deps.js'
import { PrToolError } from '../pr/gh-client.js'
import { updatePullRequest } from '../pr/update-pull.js'
import { validatePullRequest } from '../pr/validate-pull.js'
import { TEXT, UsageError } from '../state/context.js'
import type { CliIo } from './run.js'

export const PR_WRITE_HELP = `Usage: supervisor pr validate --input <file>
       supervisor pr create --input <file>
       supervisor pr update --input <file>

The same as the MCP tools pr_validate, pr_create and pr_update, for an agent or a script without
MCP. <file> is a JSON object with that tool's arguments:
  all       repository ("owner/repo"), title, body, provenance {harness, version, models, session,
            ids, role, fields}; title and body are optional for update
  validate  pr (audits the description against that open pull request), or provenanceSection in
            place of provenance
  create    head, base (default: the default branch), draft, issue
  update    pr, issue
"supervisor session-ids --json" prints provenance.session and provenance.ids.

Prints the result as JSON. Exits 0 when the description is valid or was written, 1 when it is
invalid or a step failed, and 2 on a bad command line, file or argument. When create says that the
pull request was opened but a later step failed, finish with update; do not create it again.

Options:
  --input <file>  The arguments, as a JSON object (required)
  -h, --help      Show help
`

type PrWriteCommand = 'validate' | 'create' | 'update'

async function readInput(args: string[]): Promise<Record<string, unknown>> {
  const { values } = parseArgs({ args, options: { input: TEXT } })
  if (values.input === undefined) throw new UsageError('--input <file> is required')
  let input: unknown
  try {
    input = JSON.parse(await readFile(values.input, 'utf8'))
  } catch (error) {
    throw new UsageError(`--input could not be read as JSON: ${(error as Error).message}`)
  }
  if (!isObject(input)) throw new UsageError('--input must hold a JSON object')
  return input
}

// Each function checks every argument itself, so the file's object can go in as it is.
async function runWrite(command: PrWriteCommand, input: unknown, deps: PrDeps) {
  switch (command) {
    case 'validate':
      return await validatePullRequest(input as PrValidateArgs, deps)
    case 'create':
      return await createPullRequest(input as PrCreateArgs, deps)
    case 'update':
      return await updatePullRequest(input as PrUpdateArgs, deps)
  }
}

export async function runPrWrite(
  command: PrWriteCommand,
  args: string[],
  io: CliIo,
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(PR_WRITE_HELP)
    return 0
  }
  const fail = (error: unknown, usage: boolean): number => {
    io.stderr(
      `supervisor pr ${command}: ${(error as Error).message}\n${usage ? PR_WRITE_HELP : ''}`,
    )
    return usage ? 2 : 1
  }
  let input: Record<string, unknown>
  try {
    input = await readInput(args)
  } catch (error) {
    return fail(error, true)
  }
  try {
    const deps = { env: io.env, cwd: process.cwd(), runProcess: io.runProcess }
    const result = await runWrite(command, input, deps)
    io.stdout(`${JSON.stringify(result, null, 2)}\n`)
    return 'valid' in result && !result.valid ? 1 : 0
  } catch (error) {
    return fail(error, error instanceof PrToolError && error.code === 'invalid-argument')
  }
}
