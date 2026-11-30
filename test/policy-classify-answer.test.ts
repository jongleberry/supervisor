import { readFile, symlink, writeFile } from 'node:fs/promises'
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

/** Stage a reply in `<out>/<name>.reply`, as the skill does, then run classify-answer on it. */
async function answer(out: string, reply: string, name = 'flake_fix') {
  const file = join(out, `${name}.reply`)
  await writeFile(file, reply)
  return await policy(
    ['classify-answer', '--out', out, '--name', name, '--reply-file', file],
    classifyGh().run,
  )
}

const exists = (path: string) =>
  readFile(path, 'utf8').then(
    () => true,
    () => false,
  )

describe('supervisor policy classify-answer', () => {
  it('writes a valid reply file byte for byte, and classify-collect reads it', async () => {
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

  it('refuses a reply that is not allowed, with the reason, and writes no answer', async () => {
    const cases: Array<[string, string]> = [
      ['I think yes', 'not JSON'],
      ["I can't tell'; touch pwned; echo '$(id) `id` \"x\"", 'not JSON'],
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

  it('judges shell metacharacters on content alone', async () => {
    const out = await prepared()
    const reply = `{"answer": "yes"}\n# it's "quoted"; $(id) \`id\` && rm -rf /\n`
    expect((await answer(out, reply)).code).toBe(1)
    expect(await exists(join(out, 'flake_fix.answer.json'))).toBe(false)
    const ok = await answer(out, `{"answer": "yes"}`)
    expect(ok.code).toBe(0)
  })

  it('keeps an earlier answer when a later reply is refused', async () => {
    const out = await prepared()
    await answer(out, '{"answer": "no"}')
    expect((await answer(out, 'oops')).code).toBe(1)
    expect(await readFile(join(out, 'flake_fix.answer.json'), 'utf8')).toBe('{"answer": "no"}')
  })

  it('refuses a reply file outside --out, a missing one, and a symlink out of it', async () => {
    const out = await prepared()
    const elsewhere = await tempDir()
    const outside = join(elsewhere, 'reply')
    await writeFile(outside, '{"answer": "yes"}')
    await symlink(outside, join(out, 'link.reply'))
    for (const file of [outside, join(out, 'link.reply'), out, join(out, 'missing.reply')]) {
      const result = await policy(
        ['classify-answer', '--out', out, '--name', 'flake_fix', '--reply-file', file],
        classifyGh().run,
      )
      expect(result.code).toBe(1)
      expect(result.stderr).toMatch(/the reply file (is not inside --out|cannot be read)/)
      expect(await exists(join(out, 'flake_fix.answer.json'))).toBe(false)
    }
  })

  it('accepts a reply file whose name starts with two dots inside --out', async () => {
    const out = await prepared()
    const file = join(out, '..reply')
    await writeFile(file, '{"answer": "yes"}')
    const result = await policy(
      ['classify-answer', '--out', out, '--name', 'flake_fix', '--reply-file', file],
      classifyGh().run,
    )
    expect(result.code).toBe(0)
    expect(await exists(join(out, 'flake_fix.answer.json'))).toBe(true)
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

  it('is a usage error without --name or --reply-file, with other options, or without a manifest', async () => {
    const out = await prepared()
    const run = classifyGh().run
    const missing = await policy(['classify-answer', '--out', out, '--name', 'flake_fix'], run)
    expect(missing.code).toBe(2)
    expect(missing.stderr).toContain('--name and --reply-file are required.')
    for (const extra of [['x'], ['--reviewer', 'a'], ['--supervisor-policy']]) {
      const result = await policy(
        ['classify-answer', '--out', out, '--name', 'a', '--reply-file', 'f', ...extra],
        run,
      )
      expect(result.code).toBe(2)
      expect(result.stderr).toContain('classify-answer takes only --out, --name and --reply-file.')
    }
    const none = await answer(await tempDir(), '{}')
    expect(none.code).toBe(2)
    expect(none.stderr).toContain('manifest.json')
  })

  it('has no --json option: the reply cannot be passed on the command line', async () => {
    const out = await prepared()
    const result = await policy(
      ['classify-answer', '--out', out, '--name', 'flake_fix', '--json', '{"answer": "yes"}'],
      classifyGh().run,
    )
    expect(result).toMatchObject({
      code: 2,
      stdout: '',
      stderr: 'Unknown or incomplete option: --json\n',
    })
    expect(await exists(join(out, 'flake_fix.answer.json'))).toBe(false)
  })
})
