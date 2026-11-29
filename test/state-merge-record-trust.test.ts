import { readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops } from './helpers/loop.js'
import { docs, policyLoop, record, review } from './helpers/merge-record.js'
import { file, fixture, HEAD } from './helpers/pull.js'

describe('supervisor state merge-record: what it trusts', () => {
  afterEach(cleanupLoops)

  it('maps claude/code_review from GitHub, and passes --classifiers through', async () => {
    const loop = await policyLoop()
    const bare = fixture({ files: [file('docs/guide.md')], reviews: [] })
    const without = await record(loop, bare)
    expect(without.code).toBe(1)
    expect(without.stderr).toContain('next step is "request_review"')
    expect((await record(loop, docs())).code).toBe(0)
    const path = join(dirname(loop.stateDir), 'classifiers.json')
    const pull = { repository: 'example-org/example-repo', number: 7, head: HEAD }
    await writeFile(
      path,
      JSON.stringify({ pull, 'repo/other': { status: 'complete', value: 'x' } }),
    )
    const done = await record(loop, docs(), ['--classifiers', path])
    expect(done).toMatchObject({ code: 0, stderr: '' })
    const [plain, filed] = (await loop.state()).mergeRecords
    expect(plain.classifiers).toEqual({ 'claude/code_review': review })
    expect(filed.classifiers).toEqual({
      'repo/other': { status: 'complete', value: 'x' },
      'claude/code_review': review,
    })
  })

  it('ignores a claude/code_review in the file that GitHub does not hold', async () => {
    const loop = await policyLoop()
    const path = join(dirname(loop.stateDir), 'classifiers.json')
    await writeFile(path, JSON.stringify({ 'claude/code_review': review }))
    const bare = fixture({ files: [file('docs/guide.md')], reviews: [] })
    const forged = await record(loop, bare, ['--classifiers', path])
    expect(forged).toMatchObject({ code: 1, stdout: '' })
    expect(forged.stderr).toContain('next step is "request_review"')
    const noReviewer = await policyLoop()
    const config = JSON.parse(await readFile(noReviewer.env.SUPERVISOR_CONFIG!, 'utf8'))
    delete config.finalReview.reviewer
    await writeFile(noReviewer.env.SUPERVISOR_CONFIG!, JSON.stringify(config))
    const other = await record(noReviewer, docs(), ['--classifiers', path])
    expect(other.stderr).toContain('next step is "request_review"')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses classifiers collected for another head, or a file that is not classifiers', async () => {
    const loop = await policyLoop()
    const path = join(dirname(loop.stateDir), 'classifiers.json')
    const pull = { repository: 'example-org/example-repo', number: 7, head: 'c'.repeat(40) }
    await writeFile(path, JSON.stringify({ pull }))
    const stale = await record(loop, docs(), ['--classifiers', path])
    expect(stale).toEqual({
      code: 1,
      stdout: '',
      stderr: `merge-record: --classifiers is for head ${'c'.repeat(40)}, not --head ${HEAD}\n`,
      calls: [],
    })
    await writeFile(path, '[]')
    expect((await record(loop, docs(), ['--classifiers', path])).stderr).toContain(
      'Classifiers JSON must be an object',
    )
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('holds no state lock during the check, and refuses a stop set during it', async () => {
    const loop = await policyLoop()
    const lock = join(loop.stateDir, 'state.lock')
    const held: boolean[] = []
    const probe = async () => {
      held.push(
        await stat(lock).then(
          () => true,
          () => false,
        ),
      )
    }
    expect((await record(loop, fixture(), [], HEAD, probe)).code).toBe(0)
    expect(held).toEqual([false])
    const stopping = async () => {
      await loop.cli(['stop', '--reason', 'mid-check'])
    }
    const stopped = await record(loop, fixture(), [], HEAD, stopping)
    expect(stopped).toMatchObject({ code: 3, stdout: '' })
    expect(stopped.stderr).toContain('(mid-check)')
    expect((await loop.state()).mergeRecords).toHaveLength(1)
  })

  it('reads the reviews once, for the approvers and for claude/code_review', async () => {
    const loop = await policyLoop()
    const done = await record(loop, docs())
    expect(done).toMatchObject({ code: 0, stderr: '' })
    const reads = done.calls.filter((args) => args.some((arg) => arg.includes('/reviews?')))
    expect(reads).toHaveLength(1)
    expect(reads[0]!.at(-1)).toContain('body')
    expect((await loop.state()).mergeRecords[0].classifiers).toEqual({
      'claude/code_review': review,
    })
  })
})
