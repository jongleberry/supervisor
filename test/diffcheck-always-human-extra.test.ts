import { describe, expect, it } from 'vitest'
import { hitsFor } from './helpers/diff.js'

const hits = (path: string, lines: string[]) => hitsFor('always-human', { path, lines, start: 10 })
const PIN = (name: string, sha: string) => `      - uses: ${name}@${sha.repeat(40)}`
const ACTION = '.github/actions/setup/action.yml'

describe('always-human composite actions', () => {
  it('lets a pinned action bump through in a composite action', () => {
    const lines = [`-${PIN('actions/checkout', 'a')}`, `+${PIN('actions/checkout', 'b')}`]
    expect(hits(ACTION, lines)).toEqual([])
  })

  it('keeps the path rule for any other edit of a composite action', () => {
    expect(hits(ACTION, ['+  run: ls'])).toEqual([`CI workflow ${ACTION}`])
  })
})

describe('always-human TRUNCATE', () => {
  it.each([
    'TRUNCATE events;',
    'truncate public.events cascade',
    'TRUNCATE ONLY events',
    'Truncate Only "Events", logs RESTART IDENTITY',
    'await sql`truncate events`',
    'TRUNCATE a, b;',
    'TRUNCATE "public"."events";',
    'TRUNCATE public."events"',
    'TRUNCATE "public".events',
    'truncate a.b.c cascade',
  ])('hits on %s', (text) => {
    expect(hits('src/q.ts', [`+  ${text}`])).toEqual(['irreversible delete src/q.ts:10'])
  })

  it.each([
    '// truncate the long text before it is shown',
    'const short = truncateText(body, 80)',
    'const truncate = true',
    '// we truncate the output, then wrap it',
  ])('does not hit on %s', (text) => {
    expect(hits('src/q.ts', [`+  ${text}`])).toEqual([])
  })
})
