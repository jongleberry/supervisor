import type { DiffFile } from './types.js'

/** Saved analyzer input and expected output: text a rule's tests read, never run. */
const FIXTURE_PATH =
  /(^|\/)(fixtures?|__fixtures__|testdata|test-data|test-cases|__snapshots__)\/|\.fixtures?\.\w+$|\.snap$/

/** Rust test code: an integration test directory, `tests.rs`, or a `*_tests.rs` module. */
const RUST_TEST_PATH = /(^|\/)tests\/.+\.rs$|(^|\/)tests\.rs$|_tests\.rs$/

/** Rust source of a crate that reads migrations (`crates/<name>/src/**\/migration/**`); it is not one. */
const ANALYZER_MIGRATION = /^crates\/[^/]+\/src\/(?:.+\/)?migrations?\/.+\.rs$/

/** Whether a path is fixture data or a snapshot, which no rule's tests execute. */
export function isFixturePath(path: string): boolean {
  return FIXTURE_PATH.test(path)
}

/**
 * Whether every path of the file is fixture data or Rust test code, where a lock clause or a DROP
 * statement is text under test (often inside a string literal), not something that runs. A rename
 * counts only when both ends are inert, so a file cannot move out of a fixture tree to hide.
 */
export function isInertFile(file: DiffFile): boolean {
  return [file.path, file.oldPath].every(
    (path) => FIXTURE_PATH.test(path) || RUST_TEST_PATH.test(path),
  )
}

/** Whether a path is Rust source of an analyzer that reads migrations, not a migration itself. */
export function isAnalyzerMigrationSource(path: string): boolean {
  return ANALYZER_MIGRATION.test(path)
}
