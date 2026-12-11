import { describe, expect, it } from 'vitest'
import { scanDiff, type CheckName } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const scan = (check: CheckName, ...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), [check]).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )
const human = (...files: Parameters<typeof diffOf>) => scan('always-human', ...files)
const trade = (...files: Parameters<typeof diffOf>) => scan('tradeoff', ...files)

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

describe('trade-off content in fixtures', () => {
  it('does not fire on analyzer input saved under fixtures', () => {
    expect(
      trade(
        { path: 'fixtures/check/a/vitest.config.ts', lines: ['+  maxWorkers: 1,'] },
        { path: 'fixtures/check/b/vitest.config.ts', lines: ['+  exclude: loadWidgetExcludes(),'] },
        { path: 'test-cases/c/vitest.config.ts', lines: ['+  retry: 3,'] },
      ),
    ).toEqual([])
  })

  it('still fires on the repository own runner configuration', () => {
    expect(trade({ path: 'vitest.config.ts', lines: ['+  maxWorkers: 1,'] })).toEqual([
      'serialises a suite vitest.config.ts:1',
    ])
  })
})

describe('a Rust test moved to another file of the diff', () => {
  const gone = ['-#[test]', '-fn parses_defaults() {', '-    assert!(true);']
  const came = ['+#[test]', '+fn parses_defaults() {', '+    assert!(true);']

  it('stays clean when the attribute and function reappear in a new file', () => {
    expect(
      trade(
        { path: 'tests/parser_coverage.rs', lines: gone },
        { path: 'tests/parser_coverage/shared.rs', status: 'added', lines: came },
      ),
    ).toEqual([])
  })

  it('still fires when an unrelated test with the same declaration is added elsewhere', () => {
    expect(
      trade(
        { path: 'tests/parser.rs', lines: ['-#[test]', '-fn smoke() {', '-    decode();', '-}'] },
        {
          path: 'tests/serializer.rs',
          lines: ['+#[test]', '+fn smoke() {', '+    encode();', '+}'],
        },
      ),
    ).toEqual(['removes a test tests/parser.rs:1'])
  })

  it('still fires for a deleted file whose test only shares a declaration', () => {
    expect(
      trade(
        {
          path: 'tests/a.rs',
          status: 'deleted',
          lines: ['-#[test]', '-fn smoke() {', '-    a();'],
        },
        { path: 'tests/b.rs', lines: ['+#[test]', '+fn smoke() {', '+    b();'] },
      ),
    ).toEqual(['removes a test tests/a.rs'])
  })

  it('keys the whole test, second attribute included', () => {
    expect(
      trade(
        { path: 'tests/a.rs', lines: ['-#[test]', '-#[should_panic]', '-fn parses_defaults() {'] },
        { path: 'tests/b.rs', lines: ['+#[test]', '+#[should_panic]', '+fn parses_defaults() {'] },
      ),
    ).toEqual([])
  })

  it('reads only the removed lines as the removed test body', () => {
    expect(
      trade(
        { path: 'tests/a.rs', lines: ['-#[test]', '-fn smoke() {', '+    let kept = 1;'] },
        { path: 'tests/b.rs', lines: ['+#[test]', '+fn smoke() {'] },
      ),
    ).toEqual([])
  })

  it('still fires when the function that follows is a different test', () => {
    expect(
      trade(
        { path: 'tests/a.rs', lines: gone },
        { path: 'tests/b.rs', lines: ['+#[test]', '+fn other_test() {'] },
      ),
    ).toEqual(['removes a test tests/a.rs:1'])
  })

  it('still fires when the attribute ends the hunk with no function', () => {
    expect(
      trade(
        { path: 'tests/a.rs', lines: ['-#[test]'] },
        { path: 'tests/b.rs', lines: ['+#[test]'] },
      ),
    ).toEqual(['removes a test tests/a.rs:1'])
  })

  it('still fires when the test is removed and nothing adds it', () => {
    expect(trade({ path: 'tests/a.rs', lines: gone })).toEqual(['removes a test tests/a.rs:1'])
  })
})
