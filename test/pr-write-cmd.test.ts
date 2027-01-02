import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withDiff } from './helpers/git-diff.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
import {
  createFakeGh,
  getFieldArg,
  okJson,
  VALID_BLOCK,
  VALID_BODY,
  VALID_PROVENANCE,
  VALID_RENDERED,
  VALID_SECTION,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'
import { unexpected } from './helpers/pr-ownership.js'

let temp: string
let env: Record<string, string>

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-pr-write-'))
  env = { SUPERVISOR_CONFIG: await writePrConfig(temp, 'config.json') }
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

async function inputFile(name: string, value: unknown): Promise<string> {
  const path = join(temp, name)
  await writeFile(path, typeof value === 'string' ? value : JSON.stringify(value))
  return path
}

const description = { repository: REPO, title: VALID_TITLE, body: VALID_BODY }

/** Answers the calls of a create or an update that links no issue. */
const github = () =>
  createFakeGh(
    withDiff({ code: 0, stdout: '', stderr: '' }, (args) =>
      args.includes('.default_branch')
        ? { code: 0, stdout: 'main\n', stderr: '' }
        : okJson({ number: 42, url: `https://github.com/${REPO}/pull/42`, nodeId: 'PR_42' }),
    ),
  )

describe('supervisor pr validate', () => {
  it('prints the result, and exits 0 only for a valid description', async () => {
    const valid = { ...description, provenanceSection: VALID_SECTION }
    const good = await inputFile('good.json', valid)
    const passed = await runPrCli(['pr', 'validate', '--input', good], unexpected, env)
    expect(passed).toMatchObject({ code: 0, stderr: '' })
    expect(JSON.parse(passed.stdout)).toMatchObject({ valid: true, errors: [] })

    const bad = await inputFile('bad.json', { ...valid, body: 'No sections.' })
    const failed = await runPrCli(['pr', 'validate', '--input', bad], unexpected, env)
    expect(failed).toMatchObject({ code: 1, stderr: '' })
    expect(JSON.parse(failed.stdout).errors).toContainEqual(
      expect.objectContaining({ rule: 'section-problem' }),
    )
  })

  it('exits 2 with help for a bad command line, file or argument', async () => {
    const cases: Array<[string[], string]> = [
      [[], '--input <file> is required'],
      [['--input', join(temp, 'absent.json')], '--input could not be read as JSON'],
      [['--input', await inputFile('text.json', 'not json')], '--input could not be read as JSON'],
      [['--input', await inputFile('list.json', [])], '--input must hold a JSON object'],
      [
        ['--input', await inputFile('extra.json', { ...description, labels: [] })],
        'Unknown argument: labels.',
      ],
    ]
    for (const [args, message] of cases) {
      const result = await runPrCli(['pr', 'validate', ...args], unexpected)
      expect(result).toMatchObject({ code: 2, stdout: '' })
      expect(result.stderr).toContain(`supervisor pr validate: ${message}`)
      expect(result.stderr).toContain('Usage: supervisor pr validate')
    }
  })

  it('prints help', async () => {
    const result = await runPrCli(['pr', 'create', '--help'], unexpected)
    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(result.stdout).toContain('supervisor pr create --input <file>')
  })
})

describe('supervisor pr create and update', () => {
  it('opens a pull request that is not a draft unless the file says so', async () => {
    const gh = github()
    const input = await inputFile('create.json', {
      ...description,
      head: 'fix-upload-retry',
      provenance: VALID_PROVENANCE,
    })
    const result = await runPrCli(['pr', 'create', '--input', input], gh.run, env)
    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(JSON.parse(result.stdout)).toMatchObject({ pr: 42, provenance: VALID_RENDERED })
    const { args } = gh.calls.find((call) => call.args.includes(`repos/${REPO}/pulls`))!
    expect(getFieldArg(args, 'draft')).toBe('false')
    expect(getFieldArg(args, 'body')).toBe(`${VALID_BODY}\n\n${VALID_BLOCK}`)
  })

  it('updates a pull request', async () => {
    const gh = github()
    const input = await inputFile('update.json', {
      ...description,
      pr: 42,
      provenance: VALID_PROVENANCE,
    })
    const result = await runPrCli(['pr', 'update', '--input', input], gh.run, env)
    expect(result).toMatchObject({ code: 0, stderr: '' })
    const write = gh.calls.find((call) => call.args.includes('PATCH'))
    expect(write?.args).toContain(`repos/${REPO}/pulls/42`)
  })

  it('exits 1 without help when GitHub refuses the write', async () => {
    const input = await inputFile('refused.json', {
      ...description,
      head: 'fix-upload-retry',
      base: 'main',
      provenance: VALID_PROVENANCE,
    })
    const refuse = async () => ({ code: 1, stdout: '', stderr: 'HTTP 502' })
    const result = await runPrCli(['pr', 'create', '--input', input], refuse, env)
    expect(result).toMatchObject({ code: 1, stdout: '' })
    expect(result.stderr).toContain('HTTP 502')
    expect(result.stderr).not.toContain('Usage')
  })
})
