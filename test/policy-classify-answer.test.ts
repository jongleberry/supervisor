import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyGh, policy, PR, tempDir } from './helpers/classify.js'
import { policyDir } from './helpers/pull.js'

const DIR = policyDir('classify-flake-fix')

async function prepared(): Promise<string> {
  const out = await tempDir()
  await policy(['classify-prepare', ...PR, '--dir', DIR, '--out', out], classifyGh().run)
  return out
}

const answer = (out: string, reply: string, name = 'flake_fix') =>
  policy(['classify-answer', '--out', out, '--name', name, '--json', reply], classifyGh().run)

const exists = (path: string) =>
  readFile(path, 'utf8').then(
    () => true,
    () => false,
  )

describe('supervisor policy classify-answer', () => {
  it('writes a valid reply byte for byte, and classify-collect reads it', async () => {
    const out = await prepared()
    const path = join(out, 'flake_fix.answer.json')
    const result = await answer(out, '{ "answer":"yes" }\n')
    expect(result).toEqual({ code: 0, stdout: `${path}\n`, stderr: '' })
    expect(await readFile(path, 'utf8')).toBe('{ "answer":"yes" }\n')
    const collected = await policy(['classify-collect', '--out', out], classifyGh().run)
    expect(collected.code).toBe(0)
    const results = JSON.parse(await readFile(join(out, 'classifiers.json'), 'utf8'))
    expect(results['repo/flake_fix'].value).toBe('yes')
  })

  it('refuses a reply that is not allowed, with the reason, and writes nothing', async () => {
    const cases: Array<[string, string]> = [
      ['I think yes', 'not JSON'],
      ['["yes"]', 'not a JSON object'],
      ['{"answer": "maybe"}', 'missing or not an allowed value'],
      ['{}', "output 'answer' is missing"],
      ['{"answer": "yes", "extra": "no"}', "names 'extra'"],
    ]
    for (const [reply, reason] of cases) {
      const out = await prepared()
      const result = await answer(out, reply)
      expect(result.code).toBe(1)
      expect(result.stdout).toBe('')
      expect(result.stderr).toMatch(/^repo\/flake_fix: reply refused, nothing written: /)
      expect(result.stderr).toContain(reason)
      expect(await exists(join(out, 'flake_fix.answer.json'))).toBe(false)
    }
  })

  it('keeps an earlier answer when a later reply is refused', async () => {
    const out = await prepared()
    await answer(out, '{"answer": "no"}')
    expect((await answer(out, 'oops')).code).toBe(1)
    expect(await readFile(join(out, 'flake_fix.answer.json'), 'utf8')).toBe('{"answer": "no"}')
  })

  it('refuses an unknown classifier name and one the manifest lists with an error', async () => {
    const out = await prepared()
    const unknown = await answer(out, '{"answer": "yes"}', 'other')
    expect(unknown.code).toBe(1)
    expect(unknown.stderr).toContain('it is not a classifier in the manifest')
    await writeFile(
      join(out, 'manifest.json'),
      JSON.stringify({
        pull: { repository: PR[0], number: 7, head: 'h' },
        classifiers: [{ name: 'broken', error: 'No def.yml' }],
      }),
    )
    const broken = await answer(out, '{"answer": "yes"}', 'broken')
    expect(broken.code).toBe(1)
    expect(broken.stderr).toContain('it has no input: No def.yml')
  })

  it('is a usage error without --name or --json, with other options, or without a manifest', async () => {
    const out = await prepared()
    const run = classifyGh().run
    const missing = await policy(['classify-answer', '--out', out, '--name', 'flake_fix'], run)
    expect(missing.code).toBe(2)
    expect(missing.stderr).toContain('--name and --json are required.')
    for (const extra of [['x'], ['--reviewer', 'a'], ['--supervisor-policy']]) {
      const result = await policy(
        ['classify-answer', '--out', out, '--name', 'a', '--json', '{}', ...extra],
        run,
      )
      expect(result.code).toBe(2)
      expect(result.stderr).toContain('classify-answer takes only --out, --name and --json.')
    }
    const none = await answer(await tempDir(), '{}')
    expect(none.code).toBe(2)
    expect(none.stderr).toContain('manifest.json')
  })
})
