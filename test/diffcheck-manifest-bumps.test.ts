import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const human = (...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), ['always-human']).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )

describe('manifests and lockfiles are not path hits for a version change', () => {
  const dep = (from: string, to: string) => [
    '-    "left-pad": "' + from + '",',
    '+    "left-pad": "' + to + '",',
  ]

  it('stays clean for a dependency version bump under a payments path', () => {
    expect(
      human({ path: 'packages/payments/package.json', lines: dep('^1.0.0', '^1.1.0') }),
    ).toEqual([])
  })

  it('stays clean when the dependencies header is in view', () => {
    expect(
      human({
        path: 'payments/package.json',
        lines: ['   "dependencies": {', ...dep('1.0.0', '1.0.1')],
      }),
    ).toEqual([])
  })

  it('stays clean for a lockfile under a payments path', () => {
    expect(human({ path: 'payments/pnpm-lock.yaml', lines: ['-  a: 1', '+  a: 2'] })).toEqual([])
  })

  it.each([
    ['a new dependency', ['+    "left-pad": "^1.0.0",']],
    ['a removed dependency', ['-    "left-pad": "^1.0.0",']],
    ['a renamed key', ['-    "a": "^1.0.0",', '+    "b": "^1.1.0",']],
    ['a script', ['-    "test": "vitest",', '+    "test": "vitest run",']],
    ['the package version', ['-  "version": "1.0.0",', '+  "version": "1.0.1",']],
    ['a runtime requirement', ['-    "node": ">=20",', '+    "node": ">=24",']],
    [
      'a section that is not dependencies',
      ['   "engines": {', '-    "foo": ">=20",', '+    "foo": ">=24",'],
    ],
    ['a non-entry line', ['-  "files": [', '+  "files": ["x"]']],
    ['a git url', ['-    "a": "1.0.0",', '+    "a": "github:x/y",']],
    ['an unchanged value', ['-    "a": "1.0.0",', '+    "a": "1.0.0",']],
    ['more adds than removes', ['-    "a": "1.0.0",', '+    "a": "1.0.1",', '+    "b": "1.0.0",']],
  ])('still fires for %s', (_name, lines) => {
    expect(human({ path: 'packages/payments/package.json', lines })).toEqual([
      'payments path packages/payments/package.json',
    ])
  })

  it('still fires for a version bump in a renamed manifest and in other files', () => {
    expect(
      human({
        path: 'payments/package.json',
        from: 'old/package.json',
        status: 'renamed',
        lines: dep('1.0.0', '1.0.1'),
      }),
    ).toContain('payments path payments/package.json')
    expect(human({ path: 'payments/config.json', lines: dep('1.0.0', '1.0.1') })).toEqual([
      'payments path payments/config.json',
    ])
  })
})
