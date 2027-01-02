import { readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { answerClassifier, collectClassifiers, prepareClassifiers } from '../src/policy/index.js'
import { classifyGh, policy, PR, tempDir } from './helpers/classify.js'
import { HEAD, policyDir } from './helpers/pull.js'

const DIR = policyDir('classify-single')

describe('the classifier functions', () => {
  it('find the same relative directory whatever cwd they are given', async () => {
    const dir = await tempDir()
    const out = relative(process.cwd(), dir)
    const deps = { env: {}, cwd: await tempDir(), runProcess: classifyGh().run }
    await prepareClassifiers({ repository: PR[0]!, pr: 7, dir: DIR, out }, deps)
    await writeFile(join(dir, 'reply'), '{"answer": "yes"}')
    const replyFile = join(out, 'reply')
    const answered = await answerClassifier({ out, name: 'classify', replyFile })
    expect(answered).toEqual({
      key: 'repo/classify',
      answer: join(dir, 'classify.answer.json'),
    })
    expect(await collectClassifiers({ out }, deps)).toMatchObject({ missing: [] })
    const stored = JSON.parse(await readFile(join(dir, 'classifiers.json'), 'utf8'))
    expect(stored).toMatchObject({ 'repo/classify': { value: 'yes' } })
  })

  it('still names each missing result when a later step fails', async () => {
    const out = await tempDir()
    const manifest = {
      pull: { repository: PR[0], number: 7, head: HEAD },
      classifiers: [{ name: 'x', error: 'broken' }],
      codeReview: true,
    }
    await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest))
    const gh = classifyGh()
    const result = await policy(
      ['classify-collect', '--out', out, '--reviewer', 'reviewer-login'],
      async (command, args, ...rest) => {
        if (args.some((arg) => arg.includes('/reviews?'))) throw new Error('GitHub is down')
        return await gh.run(command, args, ...rest)
      },
    )
    expect(result.code).toBe(2)
    expect(result.stderr).toMatch(/^repo\/x: no result: broken\n.*GitHub is down/)
  })
})
