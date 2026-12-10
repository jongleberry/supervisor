import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A test config with the default `stateDir` (~/.supervisor-state) must never write the real one:
// every check now appends to <stateDir>/policy-log.jsonl.
process.env.HOME = mkdtempSync(join(tmpdir(), 'supervisor-test-home-'))
