import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A test config with the default `stateDir` (~/.supervisor-state) must never write the real one:
// every check now appends to <stateDir>/policy-log.jsonl.
const home = mkdtempSync(join(tmpdir(), 'supervisor-test-home-'))
process.env.HOME = home
process.on('exit', () => rmSync(home, { recursive: true, force: true }))
