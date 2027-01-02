import { parseArgs } from 'node:util'
import { ConfigError, loadConfig, requireStateDir } from '../config/load.js'
import { dumps, type Json } from '../lib/json.js'
import {
  listMergeRecords,
  recordMerge,
  recordStackMerge,
  type MergeContext,
  type StackMergeRequest,
} from '../merge/index.js'
import { shepherdStack } from '../shepherd/stack.js'
import { isUsageError, need, REPOSITORY, TEXT, UsageError } from '../state/context.js'
import { StoppedError, STOPPED_EXIT } from '../state/stop.js'
import { timestamp } from '../state/store.js'
import { MERGE_HELP } from './merge-help.js'
import type { CliIo } from './run.js'

type Print = (value: Json) => void

/** A required option's text, without surrounding space; an empty one is a usage error. */
function filled(value: string | undefined, flag: string): string {
  const text = need(value, flag).trim()
  if (text === '') {
    throw new UsageError(`--${flag} must not be empty`)
  }
  return text
}

async function record(args: string[], ctx: MergeContext, print: Print): Promise<void> {
  const options = { pr: TEXT, head: TEXT, review: TEXT, 'always-human': TEXT, classifiers: TEXT }
  const { values } = parseArgs({ args, options })
  const request = {
    pr: filled(values.pr, 'pr'),
    head: filled(values.head, 'head'),
    review: filled(values.review, 'review'),
    alwaysHuman: filled(values['always-human'], 'always-human'),
    classifiers: values.classifiers,
  }
  print(await recordMerge(request, ctx))
}

async function stack(args: string[], ctx: MergeContext, print: Print): Promise<void> {
  const options = { pr: TEXT, 'always-human': TEXT, classifiers: TEXT, reviewer: TEXT }
  const { values } = parseArgs({ args, options })
  const request: StackMergeRequest = {
    pr: filled(values.pr, 'pr'),
    alwaysHuman: filled(values['always-human'], 'always-human'),
    reviewer: values.reviewer?.trim(),
    classifiers: values.classifiers,
  }
  print({ ...(await recordStackMerge(request, ctx)) })
}

async function records(args: string[], ctx: MergeContext, print: Print): Promise<void> {
  const { values } = parseArgs({ args, options: { repo: TEXT, rule: TEXT } })
  if (values.repo !== undefined && !REPOSITORY.test(values.repo)) {
    throw new UsageError(`--repo '${values.repo}' must look like owner/repo`)
  }
  for (const found of await listMergeRecords(ctx.dir, values)) {
    print(found)
  }
}

const SUBCOMMANDS = new Map([
  ['record', record],
  ['stack', stack],
  ['records', records],
])

/** `supervisor merge <subcommand>`, and the older `supervisor state merge-<subcommand>` names. */
export async function runMergeCommand(args: string[], io: CliIo): Promise<number> {
  const [name, ...rest] = args
  if (name === undefined) {
    io.stderr(MERGE_HELP)
    return 2
  }
  if ([name, rest[0]].some((arg) => arg === '--help' || arg === '-h')) {
    io.stdout(MERGE_HELP)
    return 0
  }
  try {
    const run = SUBCOMMANDS.get(name)
    if (run === undefined) {
      throw new UsageError(`unknown subcommand "${name}"`)
    }
    const loaded = await loadConfig(io.env, process.cwd())
    const ctx: MergeContext = {
      dir: requireStateDir(loaded),
      loaded,
      run: io.runProcess,
      env: io.env,
      shepherdStatus: io.shepherdStatus,
      shepherdStack: io.shepherdStack ?? shepherdStack,
      now: () => timestamp(io.now()),
    }
    await run(rest, ctx, (value) => {
      io.stdout(`${dumps(value)}\n`)
    })
    return 0
  } catch (error) {
    const { message } = error as Error
    if (isUsageError(error)) {
      io.stderr(`supervisor merge: ${message}\n${MERGE_HELP}`)
      return 2
    }
    const hint =
      name !== 'records' && error instanceof ConfigError
        ? `\nmerge ${name} runs the policy check itself from the supervisor config, so it needs a valid one ($SUPERVISOR_CONFIG or .supervisor.json)`
        : ''
    io.stderr(`${message}${hint}\n`)
    return error instanceof StoppedError ? STOPPED_EXIT : 1
  }
}
