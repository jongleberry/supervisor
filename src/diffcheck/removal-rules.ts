import { removalEvidence, removalOpener } from './removal-evidence.js'
import { maskSecrets } from './secrets.js'
import { openersOf, type Opener } from './test-openers.js'
import { classifierPatch, type DiffFile, type Hit } from './types.js'

function removed(
  patch: string | undefined,
  file: DiffFile,
  line?: { line: number; text: string },
  until?: number,
): Hit {
  const where = line
    ? { line: line.line, text: `-${removalOpener(line.text).trim().slice(0, 120)}` }
    : {}
  const target = !line
    ? 'All removed tests in this deleted file'
    : until === undefined
      ? `Removed test at old line ${line.line}: -${removalOpener(line.text)}`
      : `All removed tests in old lines ${line.line} to ${until}, which no parser could read here`
  return {
    check: 'tradeoff',
    rule: 'removes a test',
    file: file.path,
    ...where,
    ...(patch === undefined
      ? { answer: 'escalate' }
      : {
          answer: 'uncertain',
          context: [`Target file (old path): ${maskSecrets(file.oldPath)}`, target],
          [classifierPatch]: patch,
        }),
  }
}

/** The removed openers of a test file that no added opener in it pairs with, and its leftover added ones. */
function unpairedIn(file: DiffFile): { removed: Opener[]; added: Opener[] } {
  const openers = openersOf(file)
  const pool = openers.filter(({ line }) => line.kind === 'add')
  const unpaired = (same: (added: Opener) => boolean) => {
    const at = pool.findIndex(same)
    if (at >= 0) pool.splice(at, 1)
    return at < 0
  }
  const gone = openers.filter(({ line }) => line.kind === 'remove')
  // How many tests an unread block holds is not known, so no added test pairs with it.
  const unread = gone.filter(({ until }) => until !== undefined)
  const left = gone
    .filter(({ until }) => until === undefined)
    .filter(({ key }) => unpaired((added) => added.key === key))
    .filter(({ title }) => title === undefined || unpaired((added) => added.title === title))
    .filter(({ line }) => unpaired((added) => added.line.block === line.block))
  return { removed: [...unread, ...left], added: pool }
}

/**
 * A test taken out of the run by deleting it: a deleted test file, a test file moved out of the test
 * paths, or a removed line that opens a test. A removed opener that is added back in the same file, as when
 * a test moves, is not a hit, nor is one edited in place (a changed title or timeout). A test replaced by
 * another test elsewhere in the file is a hit. A removed opener that another test file of the same diff
 * adds with the same title is a move between files, not a hit; a deleted test file is a hit unless
 * it holds openers and every one of them moved.
 */
export function removalHits(
  files: readonly DiffFile[],
  diff: string,
  isTest: (path: string) => boolean,
): Hit[] {
  const tests = files.filter((file) => isTest(file.path))
  const patch = removalEvidence(diff)
  const left = new Map(tests.map((file) => [file, unpairedIn(file)]))
  const elsewhere = [...left.values()].flatMap(({ added }) => added)
  const moved = ({ title }: Opener) => {
    const at = title === undefined ? -1 : elsewhere.findIndex((added) => added.title === title)
    if (at >= 0) elsewhere.splice(at, 1)
    return at >= 0
  }
  // Consume exact moves before considering replacements, regardless of file order.
  const remaining = new Map(
    tests.map((file) => [file, left.get(file)!.removed.filter((opener) => !moved(opener))]),
  )
  return files.flatMap((file) => {
    const unmoved = remaining.get(file) ?? []
    if (file.status === 'deleted') {
      const gone = left.get(file)?.removed ?? []
      const stays = gone.length === 0 || unmoved.length > 0
      return isTest(file.path) && stays
        ? [removed(elsewhere.length && gone.length ? patch : undefined, file)]
        : []
    }
    if (file.status === 'renamed' && isTest(file.oldPath) && !isTest(file.path)) {
      return [removed(undefined, file)]
    }
    return unmoved.map(({ line, until }) => removed(patch, file, line, until))
  })
}
