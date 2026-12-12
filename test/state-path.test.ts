import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

describe('supervisor state set, append, remove and show', () => {
  afterEach(cleanupLoops)

  it('keeps independent dependency holds and rejects missing revisions and live snapshots', async () => {
    const loop = await makeLoop()
    const path = ['handledFailures', 'heldDependencyUpdates']
    const run = { '123': 'issue-1' }
    await loop.seed({ handledFailures: run })
    const pr = 'example-org/example.js#12'
    const job = 'example-org/example.js:npm:/:@scope/example'
    const hold = (key: string, revision: unknown) =>
      loop.cli(['state', 'set', ...path, key, '--json', JSON.stringify(revision)])

    expect((await hold(pr, 'abc123')).code).toBe(0)
    expect((await hold(job, '2.0.0')).code).toBe(0)
    expect((await hold(job, '')).code).toBe(1)
    expect((await hold(pr, { head: 'abc123', ci: 'red' })).code).toBe(1)
    expect(JSON.parse((await loop.cli(['state', 'show', 'handledFailures'])).stdout)).toEqual({
      ...run,
      heldDependencyUpdates: { [pr]: 'abc123', [job]: '2.0.0' },
    })

    expect((await hold(job, '2.1.0')).code).toBe(0)
    expect((await loop.cli(['state', 'remove', ...path, pr])).code).toBe(0)
    expect((await loop.state()).handledFailures).toEqual({
      ...run,
      heldDependencyUpdates: { [job]: '2.1.0' },
    })
  })

  it('sets nested paths, creating parents, and writes a private indented file', async () => {
    const loop = await makeLoop()
    const key = 'lateReview.example-org/example-repo.scannedThrough'
    const keys = ['lateReview', 'example-org/example-repo', 'scannedThrough']
    const set = await loop.cli(['state', 'set', ...keys, '--json', '"2026-01-01T00:00:00Z"'])
    expect(set).toEqual({ code: 0, stdout: `{"${key}": "2026-01-01T00:00:00Z"}\n`, stderr: '' })
    await loop.cli(['state', 'set', 'escalations', '--json', '{"id":"job-1","n":[1,2]}'])
    expect((await loop.cli(['state', 'set', 'lastSweepAt', '--json=""'])).stdout).toBe(
      '{"lastSweepAt": ""}\n',
    )

    const path = join(loop.stateDir, 'state.json')
    expect(await readFile(path, 'utf8')).toBe(
      '{\n  "lateReview": {\n    "example-org/example-repo": {\n' +
        '      "scannedThrough": "2026-01-01T00:00:00Z"\n    }\n  },\n' +
        '  "escalations": {\n    "id": "job-1",\n    "n": [\n      1,\n      2\n    ]\n  },\n' +
        '  "lastSweepAt": ""\n}\n',
    )
    expect((await stat(path)).mode & 0o777).toBe(0o600)
  })

  it('sets a Phase G4 cursor under a repository whose name holds a dot, and only as a string', async () => {
    const loop = await makeLoop()
    const keys = ['promotedThrough', 'example-org/example.js']
    const set = await loop.cli(['state', 'set', ...keys, '--json', '"2026-01-01T00:00:00Z"'])
    expect(set.code).toBe(0)
    expect((await loop.state()).promotedThrough).toEqual({
      'example-org/example.js': '2026-01-01T00:00:00Z',
    })
    const bad = await loop.cli(['state', 'set', ...keys, '--json', '1'])
    expect(bad.code).toBe(1)
    expect((await loop.state()).promotedThrough).toEqual({
      'example-org/example.js': '2026-01-01T00:00:00Z',
    })
  })

  it('prints ASCII JSON with spaced separators, and show prints indented JSON', async () => {
    const loop = await makeLoop()
    const set = await loop.cli(['state', 'set', 'escalations.k', '--json', '{"é":["ü",1,null]}'])
    expect(set.stdout).toBe('{"escalations.k": {"\\u00e9": ["\\u00fc", 1, null]}}\n')
    expect(await readFile(join(loop.stateDir, 'state.json'), 'utf8')).toContain('"\\u00e9"')
    await loop.cli(['state', 'set', 'lastSweepAt', '--json', '"t"'])

    expect((await loop.cli(['state', 'show'])).stdout).toBe(
      '[\n  "escalations",\n  "lastSweepAt"\n]\n',
    )
    expect((await loop.cli(['state', 'show', 'lastSweepAt'])).stdout).toBe('"t"\n')
    expect((await loop.cli(['state', 'show', 'constructor'])).stdout).toBe('null\n')
    expect((await loop.cli(['state', 'show', 'a', 'b'])).code).toBe(2)
  })

  it('checks the shape of a top-level field and of every parent on the path', async () => {
    const loop = await makeLoop()
    const wrong = await loop.cli(['state', 'set', 'intake', '--json', '{}'])
    expect(wrong).toMatchObject({
      code: 1,
      stderr: 'state.json: intake must be array, got object\n',
    })
    expect((await loop.cli(['state', 'set', 'lastSweepAt', '--json', 'null'])).stderr).toBe(
      'state.json: lastSweepAt must be string, got null\n',
    )
    expect((await loop.cli(['state', 'set', 'intake.x', '--json', '1'])).stderr).toBe(
      'supervisor state: intake is an array, so "set" cannot address a key in it; ' +
        'use "supervisor state append"\n',
    )
    await loop.seed({ escalations: { a: 'text' } })
    expect((await loop.cli(['state', 'set', 'escalations.a.b', '--json', '1'])).stderr).toBe(
      'state.json: escalations.a must be object, got string\n',
    )
    expect((await loop.cli(['state', 'set', 'lastSweepAt', '--json', '{oops'])).stderr).toMatch(
      /^--json: /,
    )
  })

  it('rejects a path outside the known fields or with an empty key', async () => {
    const loop = await makeLoop()
    for (const path of ['unknown.key', 'intake..x', 'toString']) {
      const result = await loop.cli(['state', 'set', path, '--json', '1'])
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(
        `'${path}' must start with one of addedPhaseRunAt, commandsThrough, `,
      )
    }
    expect((await loop.cli(['state', 'set', '--json', '1'])).code).toBe(2)
    expect((await loop.cli(['state', 'set', 'intake', 'extra', '--json', '1'])).stderr).toBe(
      'supervisor state: intake is an array, so "set" cannot address a key in it; ' +
        'use "supervisor state append"\n',
    )
    expect((await loop.cli(['state', 'set', 'intake'])).stderr).toContain('--json is required')
  })

  it('stores a key named __proto__ as data without touching the prototype', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'set', 'escalations.__proto__.polluted', '--json', 'true'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    const raw = await readFile(join(loop.stateDir, 'state.json'), 'utf8')
    expect(raw).toContain('"__proto__": {\n      "polluted": true')
  })

  it('appends to a list, creating it, and trims to --keep', async () => {
    const loop = await makeLoop()
    expect(
      (await loop.cli(['state', 'append', 'handledFailures.runs', '--json', '1'])).stdout,
    ).toBe('{"handledFailures.runs": 1}\n')
    await loop.cli(['state', 'append', 'handledFailures.runs', '--json', '2'])
    const kept = await loop.cli([
      'state',
      'append',
      'handledFailures.runs',
      '--json',
      '3',
      '--keep',
      '2',
    ])
    expect(kept.stdout).toBe('{"handledFailures.runs": 2}\n')
    expect((await loop.state()).handledFailures.runs).toEqual([2, 3])
    await loop.cli(['state', 'append', 'handledFailures.runs', '--json', '4', '--keep', '0'])
    expect((await loop.state()).handledFailures.runs).toEqual([2, 3, 4])

    expect((await loop.cli(['state', 'append', 'intake', '--json', '1', '--keep', 'x'])).code).toBe(
      2,
    )
    await loop.cli(['state', 'set', 'escalations.id', '--json', '"job"'])
    expect((await loop.cli(['state', 'append', 'escalations.id', '--json', '1'])).stderr).toBe(
      'state.json: escalations.id must be array, got string\n',
    )
  })

  it('removes a key and says whether it was there', async () => {
    const loop = await makeLoop()
    expect((await loop.cli(['state', 'remove', 'escalations.id'])).stdout).toBe(
      '{"escalations.id": "absent"}\n',
    )
    expect(await loop.state()).toEqual({})
    await loop.seed({ escalations: { id: 'job', empty: null }, lastSweepAt: 't' })
    expect((await loop.cli(['state', 'remove', 'escalations.id'])).stdout).toBe(
      '{"escalations.id": "removed"}\n',
    )
    expect((await loop.cli(['state', 'remove', 'escalations.empty'])).stdout).toBe(
      '{"escalations.empty": "absent"}\n',
    )
    expect((await loop.cli(['state', 'remove', 'escalations.missing'])).stdout).toContain('absent')
    expect((await loop.cli(['state', 'remove', 'lastSweepAt'])).stdout).toContain('removed')
    expect(await loop.state()).toEqual({ escalations: {} })
    expect((await loop.cli(['state', 'remove', 'escalations.a.b'])).stderr).toBe(
      'state.json: escalations.a must be object, got null\n',
    )
  })

  it('refuses a state file that is not a JSON object, or cannot be read', async () => {
    const loop = await makeLoop()
    await loop.seed([])
    expect((await loop.cli(['state', 'show'])).stderr).toBe(
      'state.json: state.json must be object, got array\n',
    )
    await writeFile(join(loop.stateDir, 'state.json'), '{broken')
    expect(await loop.cli(['state', 'show'])).toMatchObject({ code: 1, stdout: '' })
    const blocked = await makeLoop()
    await blocked.seed({})
    await rm(join(blocked.stateDir, 'state.json'))
    await mkdir(join(blocked.stateDir, 'state.json'))
    expect((await blocked.cli(['state', 'show'])).stderr).toContain('EISDIR')
  })
})
