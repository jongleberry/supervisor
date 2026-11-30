import { readFile } from 'node:fs/promises'
import { checkChanged, checkNew, formatVerdicts, parseRun } from './gate.js'

export const USAGE = `Usage: pnpm run eval:gate -- --after <run.json> [--before <run.json>]
         [--changed <case>]... [--new <case>]...

Checks recorded \`claude plugin eval --json\` runs. A --changed case must score better with the
change in --after than in --before. A --new case must score equal or better with the change than
without it in --after. --before is required with --changed. Exits 1 when any case fails, 2 on
a usage error or an unreadable result (only schemaVersion 1 is read).
`

type Options = { before?: string; after: string; changed: string[]; added: string[] }

export function parseArgs(given: readonly string[]): Options | undefined {
  // pnpm forwards a `--` written after the script name, so `pnpm run eval:gate -- --after x` arrives with it.
  const args = given[0] === '--' ? given.slice(1) : given
  const opts: Options = { after: '', changed: [], added: [] }
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1]
    if (value === undefined) return undefined
    if (args[i] === '--before') opts.before = value
    else if (args[i] === '--after') opts.after = value
    else if (args[i] === '--changed') opts.changed.push(value)
    else if (args[i] === '--new') opts.added.push(value)
    else return undefined
  }
  const named = opts.changed.length + opts.added.length > 0
  if (!opts.after || !named || (opts.changed.length > 0 && !opts.before)) return undefined
  return opts
}

async function load(file: string) {
  return parseRun(JSON.parse(await readFile(file, 'utf8')))
}

export async function main(args: string[], stdout: (text: string) => void): Promise<number> {
  const opts = parseArgs(args)
  if (!opts) {
    stdout(USAGE)
    return 2
  }
  let after, before
  try {
    after = await load(opts.after)
    before = opts.before ? await load(opts.before) : new Map()
  } catch (err) {
    stdout(`${(err as Error).message}\n`)
    return 2
  }
  const verdicts = [
    ...opts.changed.map((name) => checkChanged(name, before.get(name), after.get(name))),
    ...opts.added.map((name) => checkNew(name, after.get(name))),
  ]
  stdout(formatVerdicts(verdicts))
  return verdicts.every((v) => v.pass) ? 0 : 1
}
