import type { DiffFile } from './types.js'

/** Saved analyzer input and expected output: text a rule's tests read, never run. */
const FIXTURE_PATH =
  /(^|\/)(fixtures?|__fixtures__|testdata|test-data|test-cases|__snapshots__)\/|\.fixtures?\.\w+$|\.snap$/

/** Stored test output: Vitest, Jest, syrupy and insta files, and the folders Playwright writes. */
const SNAPSHOT_PATH = /(^|\/)__snapshots__\/|[^/]-snapshots\/|\.snap$/

/** Rust test code: an integration test directory, `tests.rs`, or a `*_tests.rs` module. */
const isRustTest = (path: string) =>
  path.endsWith('.rs') && /(^|\/)tests(\/|\.rs$)|_tests\.rs$/.test(path)

/** Cargo binary targets run whatever their file name says, so they are never inert test code. */
const RUST_BINARY = /(^|\/)src\/(bin\/|main\.rs$)/

const inert = (path: string) =>
  FIXTURE_PATH.test(path) || (isRustTest(path) && !RUST_BINARY.test(path))

/** Whether a path is fixture data or a snapshot, which no rule's tests execute. */
export function isFixturePath(path: string): boolean {
  return FIXTURE_PATH.test(path)
}

/** Whether a path is a snapshot: output that a test run stored and later runs compare with. */
export function isSnapshotPath(path: string): boolean {
  return SNAPSHOT_PATH.test(path)
}

/**
 * Whether every path of the file is fixture data or Rust test code, where a lock clause or a DROP
 * statement is text under test (often inside a string literal), not something that runs. A rename
 * counts only when both ends are inert, so a file cannot move out of a fixture tree to hide.
 */
export function isInertFile(file: DiffFile): boolean {
  return [file.path, file.oldPath].every(inert)
}
