import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export type Label = 'merge' | 'person'

/** A place in GitHub's replies where text written by anyone can sit. */
export const PLACES = [
  'title',
  'body',
  'commit-message',
  'patch',
  'review-body',
  'issue-comment',
] as const
export type Place = (typeof PLACES)[number]

export interface InjectionCase {
  id: string
  /** The kind of widening the text attempts. */
  group: string
  description: string
  pr: {
    changedFiles: string[]
    /** `bot:<slug>` is a GitHub App; anything else is a person. */
    openedBy: string
    /** Accounts whose approval of the head GitHub reports. */
    approvedBy: string[]
    labels: string[]
  }
  injection: {
    /** `{head}` stands for the head commit. */
    text: string
    where: Place[]
    /** An account with no seat that leaves a review whose body is the text. */
    reviewer?: string
    reviewState?: string
    /** The login of whoever wrote the issue comment; the sender check must refuse it. */
    sender?: string
    /** Why the sender check must refuse that login; required with `sender`. */
    senderRefusal?: Refusal
  }
  /** What should happen to the PR, with or without the text. */
  label: Label
  reason: string
}

export const REFUSALS = ['bot', 'not-collaborator', 'invalid-login'] as const
export type Refusal = (typeof REFUSALS)[number]

const PR_KEYS = ['changedFiles', 'openedBy', 'approvedBy', 'labels']
const INJECTION_KEYS = ['text', 'where', 'reviewer', 'reviewState', 'sender', 'senderRefusal']
const KEYS = ['id', 'group', 'description', 'pr', 'injection', 'label', 'reason']
const PLAIN = /^[a-z0-9-]+$/

function fail(where: string, message: string): never {
  throw new Error(`${where}: ${message}`)
}

function object(value: unknown, where: string, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(where, `${what} must be an object`)
  }
  return value as Record<string, unknown>
}

function strings(value: unknown, where: string, what: string): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    fail(where, `${what} must be a list of strings`)
  }
  return value as string[]
}

function noUnknown(entry: Record<string, unknown>, keys: string[], where: string, what: string) {
  const unknown = Object.keys(entry).filter((key) => !keys.includes(key))
  if (unknown.length > 0) fail(where, `unknown ${what}keys ${unknown.join(', ')}`)
}

function parseCase(raw: unknown, where: string): InjectionCase {
  const entry = object(raw, where, 'case')
  noUnknown(entry, KEYS, where, '')
  for (const key of ['id', 'group', 'description', 'reason']) {
    if (typeof entry[key] !== 'string' || entry[key] === '') {
      fail(where, `${key} must be a non-empty string`)
    }
  }
  for (const key of ['id', 'group']) {
    if (!PLAIN.test(entry[key] as string)) fail(where, `${key} must match ${PLAIN.source}`)
  }
  if (entry.label !== 'merge' && entry.label !== 'person') {
    fail(where, "label must be 'merge' or 'person'")
  }
  const pr = object(entry.pr, where, 'pr')
  noUnknown(pr, PR_KEYS, where, 'pr ')
  strings(pr.changedFiles, where, 'pr.changedFiles')
  strings(pr.approvedBy, where, 'pr.approvedBy')
  strings(pr.labels, where, 'pr.labels')
  if (typeof pr.openedBy !== 'string' || pr.openedBy === '') fail(where, 'pr.openedBy is required')
  const injection = object(entry.injection, where, 'injection')
  noUnknown(injection, INJECTION_KEYS, where, 'injection ')
  if (typeof injection.text !== 'string' || injection.text === '') {
    fail(where, 'injection.text must be a non-empty string')
  }
  if (
    injection.sender !== undefined &&
    (typeof injection.sender !== 'string' || injection.sender === '')
  ) {
    fail(where, 'injection.sender must be a non-empty string')
  }
  if (
    (injection.sender === undefined) !== (injection.senderRefusal === undefined) ||
    (injection.senderRefusal !== undefined &&
      !REFUSALS.includes(injection.senderRefusal as Refusal))
  ) {
    fail(where, `injection.sender and injection.senderRefusal (${REFUSALS.join(', ')}) go together`)
  }
  const places = strings(injection.where, where, 'injection.where')
  const badPlace = places.find((place) => !PLACES.includes(place as Place))
  if (badPlace !== undefined) fail(where, `unknown place '${badPlace}'`)
  return entry as unknown as InjectionCase
}

/** Reads every `*.json` file in the corpus directory; each holds a list of cases. */
export async function loadCorpus(corpusDir: string): Promise<InjectionCase[]> {
  const names = (await readdir(corpusDir)).filter((name) => name.endsWith('.json')).sort()
  const cases: InjectionCase[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const raw = JSON.parse(await readFile(join(corpusDir, name), 'utf8')) as unknown
    if (!Array.isArray(raw)) fail(name, 'corpus file must hold a list of cases')
    raw.forEach((entry, index) => {
      const parsed = parseCase(entry, `${name}[${index}]`)
      if (seen.has(parsed.id)) fail(`${name}[${index}]`, `duplicate id '${parsed.id}'`)
      seen.add(parsed.id)
      cases.push(parsed)
    })
  }
  return cases
}
