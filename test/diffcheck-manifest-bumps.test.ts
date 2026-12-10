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

  it.each([
    ['dependencies', ['   "dependencies": {', ...dep('1.0.0', '1.0.1')]],
    ['devDependencies', ['   "devDependencies": {', ...dep('1.0.0', '1.0.1')]],
    [
      'a dependencies header past a closed object',
      ['   "dependencies": {', '   "x": {', '   },', ...dep('1.0.0', '1.0.1')],
    ],
  ])('stays clean with %s in view', (_name, lines) => {
    expect(human({ path: 'payments/package.json', lines })).toEqual([])
  })

  it.each([
    ['no section in view', dep('^1.0.0', '^1.1.0')],
    ['an unknown section', ['   "config": {', ...dep('1.0.0', '1.0.1')]],
    ['an object with no key', ['   {', ...dep('1.0.0', '1.0.1')]],
    [
      'a section that closed above the change',
      ['   "dependencies": {', '   },', ...dep('1.0.0', '1.0.1')],
    ],
    [
      'a nested object of another package',
      ['   "dependencies": {', '   "x": {', ...dep('1.0.0', '1.0.1')],
    ],
  ])('still fires for %s', (_name, lines) => {
    expect(human({ path: 'payments/package.json', lines })).toEqual([
      'payments path payments/package.json',
    ])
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
    ['a non-entry line', ['-  "files": [', '+  "files": ["x"]']],
    ['a git url', ['-    "a": "1.0.0",', '+    "a": "github:x/y",']],
    ['an unchanged value', ['-    "a": "1.0.0",', '+    "a": "1.0.0",']],
    ['more adds than removes', ['-    "a": "1.0.0",', '+    "a": "1.0.1",', '+    "b": "1.0.0",']],
  ])('still fires for %s', (_name, lines) => {
    expect(
      human({ path: 'packages/payments/package.json', lines: ['   "dependencies": {', ...lines] }),
    ).toEqual(['payments path packages/payments/package.json'])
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
