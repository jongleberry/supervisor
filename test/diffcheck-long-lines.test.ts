import { describe, expect, it } from 'vitest'
import { hitsFor } from './helpers/diff.js'

describe('a very long line is flagged, not scanned', () => {
  const long = 'a'.repeat(200_000)

  it.each([
    ['rm', `rm -${long}`],
    ['git push', `git push ${long}`],
    ['a long word', long],
  ])('flags a 200k-character line of %s', (_name, text) => {
    const always = hitsFor('always-human', { path: 'run.sh', lines: [`+${text}`] })
    expect(always).toEqual(['unreadable line run.sh:1'])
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
