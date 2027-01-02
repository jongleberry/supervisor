import { readFile, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { requiredAlwaysHumanFromConfig } from '../src/config/policy.js'
import { resolvePrAudit } from '../src/pr/audit-settings.js'
import { flakeIo, runs } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'

afterEach(cleanupLoops)

it('defaults only when neither default path exists', async () => {
  const cwd = tmpdir()
  const local = join(cwd, '.supervisor.json')
  const home = join(homedir(), '.supervisor.json')
  const flake = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--job', 'test']
  using _spy = vi.spyOn(process, 'cwd').mockReturnValue(cwd)
  const fixture = await flakeIo({ main: runs(2, 100) }, { SUPERVISOR_CONFIG: undefined })
  expect(await requiredAlwaysHumanFromConfig({}, cwd)).toEqual([])
  expect((await resolvePrAudit({}, cwd, 'o/r')).limit).toBeUndefined()
  await expect(resolvePrAudit({ SUPERVISOR_CONFIG: local }, cwd, 'o/r')).rejects.toThrow(local)
  expect(await runCli(flake, fixture.io)).toBe(0)
  const config = JSON.parse(await readFile(fixture.loop.env.SUPERVISOR_CONFIG!, 'utf8'))
  const required = [{ name: 'payments', samples: ['payments/charge.ts'] }]
  config.mergeAuthority.requiredAlwaysHuman = required
  await writeFile(home, JSON.stringify(config))
  expect(await requiredAlwaysHumanFromConfig({}, cwd)).toEqual(required)
  await symlink(join(cwd, 'missing'), local)
  await expect(requiredAlwaysHumanFromConfig({}, cwd)).rejects.toThrow(local)
  await expect(resolvePrAudit({}, cwd, 'o/r')).rejects.toThrow(local)
  expect(await runCli(flake, fixture.io)).toBe(1)
  expect(fixture.stderr()).toContain(local)
})
