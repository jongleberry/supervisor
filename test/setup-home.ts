import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

// A test config with the default `stateDir` (~/.supervisor-state) must never write the real one:
// every check now appends to <stateDir>/policy-log.jsonl.
const home = mkdtempSync(join(tmpdir(), 'supervisor-test-home-'))
process.env.HOME = home

// Point TMPDIR inside the home, so every `mkdtemp(join(tmpdir(), ...))` in the test file (and in
// any process it spawns) is removed with the home instead of piling up in the shared temp folder.
const scratch = join(home, 'tmp')
mkdirSync(scratch)
process.env.TMPDIR = scratch

// Vitest runs a test file in a worker, and a worker's exit does not fire the process `exit` event,
// so remove the home in a hook that runs once per test file.
afterAll(() => rmSync(home, { recursive: true, force: true }))
