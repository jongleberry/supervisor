import { describe, expect, it } from 'vitest'
import { claudeArgs, resultsDir, run, type Deps } from '../scripts/eval-agent/run.js'

function fake(code: number, fail?: 'export' | 'claude' | 'copy') {
  const calls: string[] = []
  const deps: Deps = {
    repoRoot: '/repo',
    makeTempDir: async () => {
      calls.push('mkdtemp')
      return '/tmp/x'
    },
    exportHead: async (root, dest) => {
      calls.push(`export ${root} ${dest}`)
      if (fail === 'export') throw new Error('archive failed')
    },
    runClaude: async (args, cwd) => {
      calls.push(`claude ${args.join(' ')} @ ${cwd}`)
      if (fail === 'claude') throw new Error('spawn failed')
      return code
    },
    copyDir: async (from, to) => {
      calls.push(`copy ${from} ${to}`)
      if (fail === 'copy') throw new Error('EACCES')
    },
    removeDir: async (dir) => {
      calls.push(`remove ${dir}`)
    },
  }
  return { deps, calls }
}

describe('claudeArgs', () => {
  it('passes the arguments through after `plugin eval`', () => {
    expect(claudeArgs(['--runs', '1', '--case', 'a'])).toEqual([
      'plugin',
      'eval',
      '--runs',
      '1',
      '--case',
      'a',
    ])
  })

  it('drops the `--` that pnpm forwards', () => {
    expect(claudeArgs(['--', '--runs', '1'])).toEqual(['plugin', 'eval', '--runs', '1'])
  })
})

describe('resultsDir', () => {
  it('is evals/results under the root', () => {
    expect(resultsDir('/a')).toBe('/a/evals/results')
  })
})

describe('run', () => {
  it('exports, runs claude in the export, copies results back, cleans up, and returns the exit code', async () => {
    const { deps, calls } = fake(3)
    expect(await run(['--runs', '1'], deps)).toBe(3)
    expect(calls).toEqual([
      'mkdtemp',
      'export /repo /tmp/x',
      'claude plugin eval --runs 1 @ /tmp/x',
      'copy /tmp/x/evals/results /repo/evals/results',
      'remove /tmp/x',
    ])
  })

  it('removes the export when claude cannot start', async () => {
    const { deps, calls } = fake(0, 'claude')
    await expect(run([], deps)).rejects.toThrow('spawn failed')
    expect(calls.at(-1)).toBe('remove /tmp/x')
    expect(calls.some((c) => c.startsWith('copy'))).toBe(false)
  })

  it('keeps the export when the results cannot be copied out of it', async () => {
    const { deps, calls } = fake(0, 'copy')
    await expect(run([], deps)).rejects.toThrow('kept it')
    expect(calls.some((c) => c.startsWith('remove'))).toBe(false)
  })

  it('removes the export when the export fails, without running claude', async () => {
    const { deps, calls } = fake(0, 'export')
    await expect(run([], deps)).rejects.toThrow('archive failed')
    expect(calls).toEqual(['mkdtemp', 'export /repo /tmp/x', 'remove /tmp/x'])
  })
})
