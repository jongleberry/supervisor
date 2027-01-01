import type { Language } from './grammars.js'
import { readingsOf, type Reading } from './readings.js'

/** The tests one side of a hunk declares, by the index of the line each opens on. */
export interface Declared {
  tests: ReadonlySet<number>
  /** `tests`, and the lines that open a test if the parser misread where a string or a comment starts. */
  maybe: ReadonlySet<number>
  /** The lines that start with an attribute or an annotation, which does not name the test it is on. */
  attributes: ReadonlySet<number>
}

interface Reader {
  /** Whether the tokens of a line declare a test. */
  isTest: (tokens: readonly string[]) => boolean
  /** The token an attribute or an annotation starts with. */
  mark?: string
}

/** The last name of a dotted path that starts at `from`: `test` in `tokio::test`. */
function lastName(tokens: readonly string[], from: number, separator: string): string | undefined {
  let at = from
  while (tokens[at + 1] === separator) at += 2
  return tokens[at]
}

const READERS: Record<Language, Reader> = {
  go: {
    isTest: (tokens) =>
      tokens[0] === 'func' &&
      tokens.some(
        (token, i) =>
          /^Test\w*$/.test(token) && tokens[i + 1] === '(' && (i === 1 || tokens[i - 1] === ')'),
      ),
  },
  java: {
    isTest: (tokens) =>
      tokens.some((token, i) => token === '@' && lastName(tokens, i + 1, '.') === 'Test'),
    mark: '@',
  },
  python: {
    isTest: (tokens) =>
      tokens.some((token, i) => /^test\w*$/.test(token) && tokens[i - 1] === 'def'),
  },
  rust: {
    isTest: (tokens) =>
      tokens.some(
        (token, i) =>
          token === '#' && tokens[i + 1] === '[' && lastName(tokens, i + 2, '::') === 'test',
      ),
    mark: '#',
  },
}

/** The lines whose tokens pass the test, by index. */
const rowsWhere = (
  { tokens }: Reading,
  test: (tokens: readonly string[]) => boolean,
): Set<number> =>
  new Set(
    [...Map.groupBy(tokens, ({ row }) => row)]
      .filter(([, line]) => test(line.map(({ text }) => text)))
      .map(([row]) => row),
  )

const known = new WeakMap<readonly string[], { declared: Declared | undefined }>()

function read(language: Language, side: readonly string[]): Declared | undefined {
  const { mark, isTest } = READERS[language]
  const readings = readingsOf(language, side)
  if (!readings) return undefined
  const found = readings.map((reading) => ({ reading, tests: rowsWhere(reading, isTest) }))
  const [plain, ...others] = found as [(typeof found)[0], ...typeof found]
  // The text never says where it starts. Most hunks start in code, so that reading wins when it has
  // no error, and on a tie. Without an error the others still count as `maybe`: a hunk can close one
  // string at its top and open another at its end.
  const { reading, tests } = plain.reading.whole
    ? plain
    : others
        .filter((other) => !other.reading.quoted)
        .reduce((best, next) => (next.tests.size > best.tests.size ? next : best), plain)
  return {
    tests,
    maybe: new Set(found.flatMap((each) => [...each.tests])),
    attributes: rowsWhere(reading, ([token]) => token === mark),
  }
}

/** The tests of one side of a hunk, or `undefined` when its grammar cannot be loaded here. */
export function declaredIn(language: Language, side: readonly string[]): Declared | undefined {
  const found = known.get(side) ?? { declared: read(language, side) }
  known.set(side, found)
  return found.declared
}
