import { describe, expect, it } from 'vitest'
import { ghJson, ghJsonLines, PrToolError, runGh } from '../src/pr/gh-client.js'

const run = (stdout: string) => async () => ({ code: 0, stdout, stderr: '' })

async function caught(promise: Promise<unknown>): Promise<PrToolError> {
  try {
    await promise
  } catch (err) {
    return err as PrToolError
  }
  throw new Error('expected a rejection')
}

describe('gh client errors', () => {
  it('keeps the parse error as the cause and sets a code', async () => {
    const single = await caught(ghJson(run('{bad'), [], 'x'))
    expect(single).toBeInstanceOf(PrToolError)
    expect(single.code).toBe('gh-invalid-response')
    expect(single.cause).toBeInstanceOf(SyntaxError)

    const lines = await caught(ghJsonLines(run('{bad\n'), [], 'x'))
    expect(lines.code).toBe('gh-invalid-response')
    expect(lines.cause).toBeInstanceOf(SyntaxError)
  })

  it.each([
    ['gh: Not Found (HTTP 404)', 'not-found'],
    ['your token has not been granted the required scopes: read:project', 'insufficient-scope'],
    ['insufficient_scopes', 'insufficient-scope'],
    ['HTTP 502: bad gateway', 'gh-failed'],
  ])('classifies the failure %j as %s where it is built', async (stderr, code) => {
    const failing = async () => ({ code: 1, stdout: '', stderr })
    expect((await caught(runGh(failing, [], 'x'))).code).toBe(code)
  })

  it('defaults details to an empty object and has no cause', () => {
    expect(new PrToolError('not-found', 'm').details).toEqual({})
    expect(new PrToolError('not-found', 'm').cause).toBeUndefined()
  })
})
