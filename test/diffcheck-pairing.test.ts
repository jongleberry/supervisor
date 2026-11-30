import { describe, expect, it } from 'vitest'
import { hitsFor } from './helpers/diff.js'

const tradeoff = (path: string, lines: string[]) => hitsFor('tradeoff', { path, start: 3, lines })

describe('a lowered setting in one place does not prove a raised one elsewhere', () => {
  it('flags a raised retry flag next to a lowered one in package.json', () => {
    expect(
      tradeoff('package.json', [
        '-    "unit": "vitest --retry=5",',
        '-    "e2e": "playwright test --retries=1"',
        '+    "unit": "vitest --retry=1",',
        '+    "e2e": "playwright test --retries=5"',
      ]),
    ).toEqual(['adds a retry package.json:4'])
  })

  it('still proves each retry by its own line', () => {
    expect(
      tradeoff('package.json', [
        '-    "unit": "vitest --retry=5",',
        '-    "e2e": "playwright test --retries=5"',
        '+    "unit": "vitest --retry=1",',
        '+    "e2e": "playwright test --retries=2"',
      ]),
    ).toEqual([])
  })

  it('flags a raised retry config next to a lowered one', () => {
    expect(
      tradeoff('vitest.config.ts', [
        '-  retry: 5,',
        '-  e2e: { retries: 1 }',
        '+  retry: 1,',
        '+  e2e: { retries: 5 }',
      ]),
    ).toEqual(['adds a retry vitest.config.ts:4'])
  })

  it('flags a raised timeout flag next to a lowered one in package.json', () => {
    expect(
      tradeoff('package.json', [
        '-    "unit": "vitest --timeout 9000",',
        '-    "e2e": "playwright test --timeout 1000"',
        '+    "unit": "vitest --timeout 1000",',
        '+    "e2e": "playwright test --timeout 9000"',
      ]),
    ).toEqual(['raises a timeout package.json:4'])
  })

  it('flags a raised named timeout next to a lowered one', () => {
    expect(
      tradeoff('vitest.config.ts', [
        '-  testTimeout: 9000,',
        '-  hookTimeout: 1000,',
        '+  testTimeout: 1000,',
        '+  hookTimeout: 9000,',
      ]),
    ).toEqual(['raises a timeout vitest.config.ts:4'])
  })
})

describe('a regex literal before a closing timeout line makes the opener unreadable', () => {
  const raise = (body: string[]) =>
    tradeoff('test/a.test.ts', [
      '   setTimeout(() => {',
      ...body.map((line) => `   ${line}`),
      '-  }, 1000)',
      '+  }, 30000)',
    ])

  it.each([
    ['a quote', "expect(v).toMatch(/it's/)"],
    ['an unbalanced parenthesis', 'expect(v).toMatch(/\\(/)'],
    ['a regex assignment', 'const re = /"(/'],
    ['a regex after return', 'return /(a/.test(x)'],
  ])('flags a raised timeout after a regex with %s', (_name, line) => {
    expect(raise([line])).toHaveLength(1)
  })

  it('reads division as division', () => {
    expect(raise(['const half = total / 2', "const s = '('"])).toEqual([])
    expect(raise(['const half = (a) / 2'])).toEqual([])
  })
})

describe('a very long line is flagged, not scanned', () => {
  const long = 'a'.repeat(200_000)

  it.each([
    ['rm', `rm -${long}`],
    ['git push', `git push ${long}`],
    ['a long word', long],
  ])('flags a 200k-character line of %s quickly', (_name, text) => {
    const start = performance.now()
    const always = hitsFor('always-human', { path: 'run.sh', lines: [`+${text}`] })
    const trade = hitsFor('tradeoff', { path: 'package.json', lines: [`+${text}`] })
    expect(performance.now() - start).toBeLessThan(2000)
    expect(always).toEqual(['unreadable line run.sh:1'])
    expect(trade).toEqual(['unreadable line package.json:1'])
  })

  it('flags a removed long line too', () => {
    expect(hitsFor('always-human', { path: 'run.sh', lines: [`-${'a'.repeat(20_000)}`] })).toEqual([
      'unreadable line run.sh:1',
    ])
  })

  it('does not flag a long line in a doc', () => {
    expect(
      hitsFor('always-human', { path: 'README.md', lines: [`+${'a'.repeat(200_000)}`] }),
    ).toEqual([])
  })

  it('still reads force pushes and recursive deletes on short lines', () => {
    const run = (line: string) => hitsFor('always-human', { path: 'run.sh', lines: [line] })
    expect(run('+git push -f origin x')).toEqual(['irreversible delete run.sh:1'])
    expect(run('+git push origin x')).toEqual([])
    expect(run('+rm -r')).toEqual(['irreversible delete run.sh:1'])
  })
})
