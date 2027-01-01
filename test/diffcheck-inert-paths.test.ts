import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const human = (...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), ['always-human']).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )

const DROP = '+("0002.sql", "CREATE TEMP TABLE c (id int); DROP TABLE parent CASCADE;"),'
const LOCK = '+SELECT id FROM t FOR SHARE'

describe('always-human content in fixtures and Rust tests', () => {
  it.each([
    'crates/x/tests/redundant_index.rs',
    'crates/x/src/docker/tests.rs',
    'crates/x/src/embedded/transaction_callback_tests.rs',
    'fixtures/postgres/edge-cases/drop-inventory.sql',
    'test-cases/postgres/routine-drop-scope/replay.sql',
    'crates/x/tests/common/snapshots/lock_inventory.snap',
  ])('does not fire a delete or lock rule in %s', (path) => {
    expect(human({ path, lines: [DROP, LOCK] })).toEqual([])
  })

  it('still fires the same lines in a source file', () => {
    expect(human({ path: 'crates/x/src/run.rs', lines: [DROP, LOCK] })).toEqual([
      'irreversible delete crates/x/src/run.rs:1',
      'lock or isolation level crates/x/src/run.rs:2',
    ])
  })

  it.each(['crates/x/src/bin/run_tests.rs', 'src/bin/tests/clean.rs', 'src/main.rs'])(
    'still fires in the Cargo binary %s',
    (path) => {
      expect(human({ path, lines: ['+Command::new("sh").arg("rm -rf build")'] })).toEqual([
        `irreversible delete ${path}:1`,
      ])
    },
  )

  it('still fires in a shell script outside the fixture and test paths', () => {
    expect(human({ path: 'scripts/clean.sh', lines: ['+rm -rf build'] })).toEqual([
      'irreversible delete scripts/clean.sh:1',
    ])
  })

  it('still fires when a file moves out of a fixture tree', () => {
    expect(
      human({ path: 'src/db.sql', from: 'fixtures/db.sql', status: 'renamed', lines: [DROP] }),
    ).toEqual(['irreversible delete src/db.sql:1'])
  })

  it('never exempts a secret in a test file', () => {
    expect(
      human({ path: 'crates/x/src/docker/tests.rs', lines: ['+ARG API_KEY=default_val'] }),
    ).toEqual(['secret assignment crates/x/src/docker/tests.rs:1'])
  })
})

describe('always-human migration path', () => {
  it.each([
    'db/migrations/001.sql',
    'crates/migration/src/m001.rs',
    'crates/backend/src/migrations/m002_add_column.rs',
    'crates/pg-sql/src/migration/parse.rs',
  ])('still fires on %s', (path) => {
    expect(human({ path, lines: ['+fn up() {}'] })).toEqual([`migration ${path}`])
  })
})
