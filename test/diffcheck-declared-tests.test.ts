import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const trade = (...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), ['tradeoff']).map(({ rule, file, line }) => `${rule} ${file}:${line}`)
const removed = (path: string, at: number) => [`removes a test ${path}:${at}`]

describe('a removed test in a language read with a grammar', () => {
  it.each([
    ['pkg/a_test.go', 'func (s *Suite) TestA() {'],
    ['tests/test_a.py', '    async def test_a(self, tmp_path):'],
    ['tests/a.rs', '#[tokio::test(flavor = "multi_thread")]'],
    ['test/A.java', '  @org.junit.Test(timeout = 5)'],
    ['test/A.java', '  @Test public void a() {'],
  ])('is read in %s: %s', (path, text) => {
    expect(trade({ path, lines: [`-${text}`] })).toEqual(removed(path, 1))
  })

  it('is read inside the body of a Rust macro', () => {
    const lines = [' proptest! {', '-    #[test]', '-    fn a(x in 0..9) {}', ' }']
    expect(trade({ path: 'tests/a.rs', lines })).toEqual(removed('tests/a.rs', 2))
  })

  it.each([
    ['tests/test_a.py', [' ],', ' )', ' ', '-def test_a():', '-    assert f() == [']],
    ['tests/a.rs', ['     b: u8,', ' }', ' ', '-#[test]', '-fn a() {']],
    ['pkg/a_test.go', [' 	{a, b},', ' }', ' ', '-func TestA(t *testing.T) {', '-	a()']],
  ])('is read below code that the hunk cuts off in %s', (path, lines) => {
    expect(trade({ path, lines })).toEqual(removed(path, 4))
  })

  it.each([
    ['tests/test_a.py', [' the end of a docstring', ' """', '-def test_a():', '-    """One."""']],
    ['pkg/a_test.go', [' raw text`', ' ', '-func TestA(t *testing.T) {', '-	x := `b`']],
    ['test/A.java', [' * on an "AS IS" basis, it\'s', ' */', '-  @Test', '-  void a() {}']],
    ['tests/a.rs', [' it\'s "text"#;', ' ', '-#[test]', '-fn a() {}']],
  ])('is read below a string or comment that started above the hunk in %s', (path, lines) => {
    expect(trade({ path, lines })).toEqual(removed(path, 3))
  })

  it('is read below a Rust raw string with any number of hashes', () => {
    const lines = [
      '     /*',
      '     "#',
      ' "####;',
      '-#[test]',
      '-fn a() {',
      '-    f("a", "b");',
      '-}',
    ]
    expect(trade({ path: 'tests/a.rs', lines })).toEqual(removed('tests/a.rs', 4))
  })

  it('is read in code nested deeper than the call stack', () => {
    const sum = Array.from({ length: 20_000 }, () => '-	1 +')
    const lines = ['-func TestA(t *testing.T) {', '-	x := 0 +', ...sum, '-	1', '-}']
    expect(trade({ path: 'pkg/a_test.go', lines })).toEqual(removed('pkg/a_test.go', 1))
  })

  it('is asked about when the hunk may start inside a string', () => {
    const before = [' func TestA(t *testing.T) {', ' `']
    const gone = { path: 'pkg/a_test.go', lines: [...before, '-func TestB(t *testing.T) {'] }
    expect(trade(gone)).toEqual(removed('pkg/a_test.go', 3))
    // An added line that may be text in a string is not read as a test, so it proves no move.
    const came = { path: 'pkg/b_test.go', lines: [...before, '+func TestB(t *testing.T) {'] }
    expect(trade(gone, came)).toEqual(removed('pkg/a_test.go', 3))
    expect(trade(gone, { ...came, lines: came.lines.slice(2) })).toEqual(
      removed('pkg/a_test.go', 3),
    )
  })
})

it('is asked about between the end of one string and the start of the next', () => {
  const path = 'tests/test_a.py'
  const lines = [' """', ' ', '-def test_a():', '-    assert f()', ' ', ' """']
  expect(trade({ path, lines })).toEqual(removed(path, 3))
  // Nor does such text, added elsewhere, prove a move.
  const added = [' """', ' ', '+def test_a():', '+    assert f()', ' ', ' """']
  expect(trade({ path, lines }, { path: 'tests/test_b.py', lines: added })).toEqual(
    removed(path, 3),
  )
})

describe('a removal the parser swallowed into a string', () => {
  // The hunk starts inside a call, and the parser pairs the closing quote of one string with the next.
  const path = 'tests/a.rs'
  const before = [
    ' &source[label.start..label.end],',
    ' "😀 #quot;"',
    ' );',
    ' 3 + "😀 #quot;".encode_utf16().count()',
    ' );',
    ' }',
  ]
  const gone = ['-#[test]', '-fn valid() {', '-    let payload = analyze("flowchart TD\\nA");']
  const after = [' ', ' #[test]', ' fn other() {']

  it('is asked about', () => {
    expect(trade({ path, lines: [...before, ...gone, ...after] })).toEqual(removed(path, 7))
  })

  it('is not asked about when the string holds no test', () => {
    const lines = [...before, '-fn valid() {', gone[2]!, ...after]
    expect(trade({ path, lines })).toEqual([])
  })
})

describe('text that only looks like a test', () => {
  it.each([
    ['tests/test_a.py', ['-# def test_a():']],
    ['tests/test_a.py', ['-    test_helper(1)']],
    ['tests/a.rs', ['-// #[test]']],
    ['tests/a.rs', ['-#[cfg(test)]']],
    ['pkg/a_test.go', ['-// func TestA(t *testing.T) {']],
    ['pkg/a_test.go', ['-func helper(t *testing.T) {']],
    ['pkg/a_test.go', ['-func newClient() TestClient {']],
    ['test/A.java', ['-  // @Test']],
    ['test/A.java', ['-  @TestFactory']],
  ])('is not a hit in %s: %j', (path, lines) => {
    expect(trade({ path, lines })).toEqual([])
  })

  it('does not stand in for a removed test', () => {
    const path = 'tests/test_a.py'
    const lines = ['-def test_a():', '-    assert f()', ' ', '+# def test_a():']
    expect(trade({ path, lines })).toEqual(removed(path, 1))
  })
})

it('tells apart the tests of a Java file moved by attribute and body', () => {
  const test = (name: string) => ['@Test', '@Tag("x")', `void ${name}() {`, '}']
  const lines = (sign: string, ...names: string[]) =>
    names.flatMap(test).map((text) => `${sign}  ${text}`)
  const gone = { path: 'test/A.java', lines: lines('-', 'a', 'b') }
  expect(trade(gone, { path: 'test/B.java', lines: lines('+', 'b', 'a') })).toEqual([])
  expect(trade(gone, { path: 'test/B.java', lines: lines('+', 'b') })).toEqual(
    removed('test/A.java', 1),
  )
})

describe('a test in a language with no grammar here', () => {
  // The file that gained the test is also asked about as a whole.
  const gone = (...files: Parameters<typeof diffOf>) =>
    trade(...files).filter((hit) => hit.startsWith('removes a test '))
  it.each(['src/test/groovy/FooTest.groovy', 'src/test/scala/FooTest.scala', 'test/foo_test.rb'])(
    'is found by its name in %s',
    (path) => {
      const lost = { path, lines: ['-  def testFoo() {'] }
      expect(gone(lost)).toEqual(removed(path, 1))
      expect(gone(lost, { path: `test/moved/${path}`, lines: ['+  def testFoo() {'] })).toEqual([])
    },
  )

  it.each([
    ['cs', '[Fact]', 'public void'],
    ['kt', '@Test', 'fun'],
  ])('is identified by the body below it in .%s files', (ext, mark, word) => {
    const lines = (sign: string, ...names: string[]) =>
      names.flatMap((name) => [`${sign}  ${mark}`, `${sign}  ${word} ${name}() {}`])
    const lost = { path: `test/A.${ext}`, lines: lines('-', 'a', 'b') }
    const path = `test/B.${ext}`
    expect(gone(lost, { path, lines: lines('+', 'b', 'a') })).toEqual([])
    expect(gone(lost, { path, lines: lines('+', 'b') })).toEqual(removed(lost.path, 1))
  })
})
