import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { configDefaults, defineConfig } from 'vitest/config'

/**
 * CPUs this process may really use. A container can see every host core
 * (`availableParallelism`) while its cgroup quota allows far fewer; vitest then starts a worker
 * per visible core and they starve each other. Measured on one CPU with coverage, 24 workers
 * stretched the first test of a file from 45ms to 1.3s (5.2s for the slowest), which is how
 * `test/state-schema.test.ts` hit the 5s default timeout in CI. One worker per usable CPU
 * finishes in the same wall time without the stall.
 */
function usableCpus(): number {
  const visible = availableParallelism()
  try {
    const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(' ')
    if (quota !== 'max') {
      return Math.max(1, Math.min(visible, Math.ceil(Number(quota) / Number(period))))
    }
  } catch {
    // No cgroup v2 quota file (macOS, or not in a container): use every visible core.
  }
  return visible
}

export default defineConfig({
  test: {
    maxWorkers: usableCpus(),
    setupFiles: ['./test/setup-home.ts'],
    exclude: [...configDefaults.exclude, 'dist/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'scripts/eval-gate/**/*.ts', 'scripts/eval-agent/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
      reporter: ['text', 'lcov'],
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
})
