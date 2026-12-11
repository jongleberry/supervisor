import { spawn, spawnSync } from 'node:child_process'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import './src-hooks.ts'

function check(result: ReturnType<typeof spawnSync>, what: string): void {
  if (result.status !== 0) throw new Error(`${what} failed: ${result.error ?? result.stderr}`)
}

const { run } = await import('./eval-agent/run.js')

process.exitCode = await run(process.argv.slice(2), {
  repoRoot: fileURLToPath(new URL('..', import.meta.url)),
  makeTempDir: () => mkdtemp(join(tmpdir(), 'supervisor-eval-')),
  async exportHead(repoRoot, dest) {
    // Inside the private directory `mkdtemp` made, not beside it in a shared temp directory.
    const tarball = join(dest, '.export.tar')
    try {
      check(spawnSync('git', ['-C', repoRoot, 'archive', '-o', tarball, 'HEAD']), 'git archive')
      check(spawnSync('tar', ['-xf', tarball, '-C', dest]), 'tar')
    } finally {
      await rm(tarball, { force: true })
    }
  },
  runClaude: (args, cwd) =>
    new Promise((resolve, reject) => {
      spawn('claude', args, { cwd, stdio: 'inherit' })
        .on('error', reject)
        .on('close', (code) => resolve(code ?? 1))
    }),
  copyDir: (from, to) =>
    cp(from, to, { recursive: true }).catch((err) => {
      if (err.code !== 'ENOENT') throw err
    }),
  removeDir: (dir) => rm(dir, { recursive: true, force: true }),
})
