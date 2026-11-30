import { fileURLToPath } from 'node:url'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { jsonText, selectFields } from '../src/cli/policy-fields.js'
import { classifyGh, policy, PR, tempDir, writeTree } from './helpers/classify.js'
import { check, fixture, HEAD, policyDir } from './helpers/pull.js'

const FLAKE = policyDir('classify-flake-fix')
const input = (name: string) =>
  fileURLToPath(new URL(`./fixtures/policies/inputs/${name}`, import.meta.url))

describe('selectFields', () => {
  it('prints only the named fields, nested ones under the name given', () => {
    const value = { a: 1, b: { c: [1, 2], d: 'x' }, e: null, list: [{ k: 1 }] }
    expect(JSON.parse(selectFields(value, 'a, b.c ,e'))).toEqual({ a: 1, 'b.c': [1, 2], e: null })
    expect(JSON.parse(selectFields(value, 'list.0.k'))).toEqual({ 'list.0.k': 1 })
    expect(jsonText({ a: 1 }, undefined)).toBe('{\n  "a": 1\n}\n')
  })

  it('names a field that is not there, and refuses an empty name', () => {
    const value = { a: { b: 1 }, s: 'text' }
    for (const spec of ['z', 'a.z', 's.length', 'a.b.c', '__proto__']) {
      expect(() => selectFields(value, spec)).toThrow(`Unknown field: ${spec}`)
    }
    for (const spec of ['', 'a,', ',a']) {
      expect(() => selectFields(value, spec)).toThrow('--fields needs a name list')
    }
  })
})

describe('--fields on policy check', () => {
  it('prints only the selection of a pull request check, and keeps the exit code', async () => {
    const result = await check(fixture(), [
      '--dir',
      policyDir('pull-facts'),
      '--fields',
      'nextStep.action,pull.head',
    ])
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toEqual({ 'nextStep.action': 'merge', 'pull.head': HEAD })
    expect(result.code).toBe(0)
  })

  it('selects from --print-input and from a written input', async () => {
    const printed = await check(fixture(), [
      '--dir',
      policyDir('pull-facts'),
      '--print-input',
      '--fields',
      'pull.head',
    ])
    expect(JSON.parse(printed.stdout)).toEqual({ 'pull.head': HEAD })
    const written = await policy(
      [
        'check',
        '--dir',
        fileURLToPath(new URL('./fixtures/policies/docs-light', import.meta.url)),
        '--input',
        input('docs-pass.json'),
        '--fields',
        'nextStep.action',
      ],
      classifyGh().run,
    )
    expect(JSON.parse(written.stdout)).toEqual({ 'nextStep.action': 'merge' })
    expect(written.code).toBe(0)
  })

  it('exits 2 with a one-line error naming an unknown field', async () => {
    const result = await check(fixture(), ['--dir', policyDir('pull-facts'), '--fields', 'nope'])
    expect(result).toMatchObject({ code: 2, stdout: '', stderr: 'Unknown field: nope\n' })
  })

  it('answers an unknown option with one line, not the usage text', async () => {
    const result = await check(fixture(), ['--jq', '.nextStep'])
    expect(result).toMatchObject({
      code: 2,
      stdout: '',
      stderr: 'Unknown or incomplete option: --jq\n',
    })
    expect(result.calls).toEqual([])
  })

  it('prints the usage text when a recognised option is last and has no value', async () => {
    const result = await check(fixture(), ['--dir', policyDir('pull-facts'), '--fields'])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('Unknown or incomplete option: --fields\n')
    expect(result.stderr).toContain('Usage:')
  })
})

describe('--fields on classify-prepare', () => {
  it('prints only the selection and still writes the whole manifest', async () => {
    const out = await tempDir()
    const args = ['classify-prepare', ...PR, '--dir', FLAKE, '--out', out]
    const result = await policy(
      [...args, '--fields', 'pull.head,classifiers.0.name'],
      classifyGh().run,
    )
    expect(JSON.parse(result.stdout)).toEqual({
      'pull.head': HEAD,
      'classifiers.0.name': 'flake_fix',
    })
    const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'))
    expect(manifest.classifiers[0]).toHaveProperty('input')
  })

  it('selects a field of a later classifier and an output a classifier declares', async () => {
    const dir = await tempDir()
    const rule = (name: string) =>
      `      - { if: 'repo/${name} = yes', verdict: { claude: approves, seats: 0 } }\n`
    const def = (output: string) =>
      `version: 1\ndescription: Q\nmodel: m\nprompt: P\noutputs: { ${output}: { type: criteria, values: [yes, no] } }\n`
    await writeTree(dir, {
      '.claude/approvals.yml':
        "version: 1\nrules:\n  - purpose: p\n    paths: ['**']\n" +
        `    verdict: { claude: comments, seats: 1 }\n    override:\n${rule('first')}${rule('second')}`,
      '.claude/classifiers/first/def.yml': def('a'),
      '.claude/classifiers/second/def.yml': def('b'),
    })
    const out = await tempDir()
    const args = ['classify-prepare', ...PR, '--dir', dir, '--out', out]
    const second = await policy([...args, '--fields', 'classifiers.1.name'], classifyGh().run)
    expect(second.stderr).toBe('')
    expect(JSON.parse(second.stdout)).toEqual({ 'classifiers.1.name': 'second' })
    const output = await policy([...args, '--fields', 'classifiers.0.outputs.a'], classifyGh().run)
    expect(JSON.parse(output.stdout)).toEqual({
      'classifiers.0.outputs.a': { type: 'criteria', values: ['yes', 'no'] },
    })
    const missing = await policy([...args, '--fields', 'classifiers.5.name'], classifyGh().run)
    expect(missing).toMatchObject({ code: 2, stderr: 'Unknown field: classifiers.5.name\n' })
  })

  it('refuses a bad field before reading, writing or deleting anything', async () => {
    const out = await tempDir()
    const old = join(out, 'flake_fix.answer.json')
    await writeFile(old, '{"answer": "yes"}')
    const gh = classifyGh()
    const args = ['classify-prepare', ...PR, '--dir', FLAKE, '--out', out, '--fields', 'nope']
    expect((await policy(args, gh.run)).code).toBe(2)
    expect(gh.calls).toEqual([])
    expect(await readdir(out)).toEqual(['flake_fix.answer.json'])
    expect(await readFile(old, 'utf8')).toBe('{"answer": "yes"}')
  })

  it('refuses a name below a scalar pull field before changing the out dir', async () => {
    const out = await tempDir()
    const old = join(out, 'flake_fix.answer.json')
    await writeFile(old, '{"answer": "yes"}')
    const gh = classifyGh()
    const args = ['classify-prepare', ...PR, '--dir', FLAKE, '--out', out]
    for (const name of ['pull.head.extra', 'pull.repository.x', 'pull.number.x']) {
      const result = await policy([...args, '--fields', name], gh.run)
      expect(result).toMatchObject({ code: 2, stdout: '', stderr: `Unknown field: ${name}\n` })
    }
    expect(gh.calls).toEqual([])
    expect(await readdir(out)).toEqual(['flake_fix.answer.json'])
    expect(await readFile(old, 'utf8')).toBe('{"answer": "yes"}')
  })

  it('answers an unknown option or field with one line, and rejects the answer options', async () => {
    const out = await tempDir()
    const args = ['classify-prepare', ...PR, '--dir', FLAKE, '--out', out]
    const jq = await policy([...args, '--jq', '.pull'], classifyGh().run)
    expect(jq).toMatchObject({
      code: 2,
      stdout: '',
      stderr: 'Unknown or incomplete option: --jq\n',
    })
    const field = await policy([...args, '--fields', 'nope'], classifyGh().run)
    expect(field).toMatchObject({ code: 2, stderr: 'Unknown field: nope\n' })
    expect((await policy([...args, '--fields', 'pull.hed'], classifyGh().run)).code).toBe(2)
    expect((await policy([...args, '--fields', 'pull,'], classifyGh().run)).code).toBe(2)
    const answer = await policy([...args, '--name', 'x'], classifyGh().run)
    expect(answer.code).toBe(2)
    expect(answer.stderr).toContain('only valid with classify-answer')
  })

  it('prints the usage text when a recognised option is last and has no value', async () => {
    const out = await tempDir()
    const result = await policy(
      ['classify-prepare', ...PR, '--out', out, '--fields'],
      classifyGh().run,
    )
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('Unknown or incomplete option: --fields\n')
    expect(result.stderr).toContain('Usage:')
    const last = await policy(['classify-prepare', ...PR, '--out'], classifyGh().run)
    expect(last.stderr).toContain('Usage:')
  })
})
