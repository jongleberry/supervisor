import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { dumps } from '../lib/json.js'
import type { StackLayer } from '../shepherd/stack.js'

/** The layers' identity, to tell whether the stack changed between two reads. */
export function shape(layers: StackLayer[]): string {
  return dumps(
    layers.map((l) => [
      l.pr,
      l.state,
      l.headRefOid.toLowerCase(),
      l.headRefName,
      l.baseRefName,
      l.stack,
      l.stackBase,
    ]),
  )
}

/** `<dir>/<N>.json` holds the classifier results of layer N, when the directory has one. */
export async function classifierFile(
  dir: string | undefined,
  pr: number,
): Promise<string | undefined> {
  if (dir === undefined) {
    return undefined
  }
  const path = join(dir, `${pr}.json`)
  return await access(path).then(
    () => path,
    () => undefined,
  )
}

export function quote(arg: string): string {
  return /^[\w./:#=@-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`
}

/** The `pr-shepherd apply merge` that lands the stack only while every layer is at its recorded head. */
export function mergeCommand(repository: string, all: StackLayer[]): string[] {
  const top = all.at(-1)!
  const guard = {
    number: top.stack,
    baseRefName: top.stackBase,
    prefix: all.map((l) => ({
      pr: l.pr,
      headRefName: l.headRefName,
      headRefOid: l.headRefOid.toLowerCase(),
      baseRefName: l.baseRefName,
    })),
  }
  const target = `${repository}#${top.pr}`
  const sha = top.headRefOid.toLowerCase()
  return [
    'pr-shepherd',
    'apply',
    'merge',
    target,
    '--require-sha',
    sha,
    '--merge-action',
    'default',
  ].concat(['--expected-stack', JSON.stringify(guard), '--transport', 'rest'])
}
