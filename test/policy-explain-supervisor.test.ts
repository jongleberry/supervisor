import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { runCli, type CliIo } from '../src/cli/run.js'

const dir = fileURLToPath(new URL('./fixtures/policies/layered/supervisor', import.meta.url))

function createTestIo() {
  const out: string[] = []
  const err: string[] = []
  const io: CliIo = {
    env: {},
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    startMcp: vi.fn(async () => undefined),
    runProcess: vi.fn(),
    shepherdStatus: vi.fn(),
    now: () => new Date(0),
  }
  return { io, stdout: () => out.join(''), stderr: () => err.join('') }
}

describe('supervisor policy explain --supervisor-policy', () => {
  it('refuses supervisor-only facts without the flag', async () => {
    const plain = createTestIo()
    expect(await runCli(['policy', 'explain', dir, 'src/app.ts'], plain.io)).toBe(2)
    expect(plain.stderr()).toContain("'pr/repository' is only allowed in supervisor policies")
  })

  it('loads the directory as the supervisor policy with the flag', async () => {
    const flagged = createTestIo()
    const args = ['policy', 'explain', '--supervisor-policy', dir, 'src/app.ts']
    expect(await runCli(args, flagged.io)).toBe(0)
    expect(flagged.stdout()).toContain('Nothing merges on its own unless a carve-out applies.')
  })
})
