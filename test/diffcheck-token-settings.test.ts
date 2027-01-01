import { describe, expect, it } from 'vitest'
import { hitInputText, scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const PY = 'tests/test_a.py'
const GO = 'pkg/a_test.go'
const RUST = 'tests/a.rs'
const JAVA = 'src/test/ATest.java'

const scan = (path: string, lines: string[]) => scanDiff(diffOf({ path, lines }), ['tradeoff'])
const found = (path: string, lines: string[]) =>
  scan(path, lines).map(({ rule, line, answer }) => `${rule} at ${line}: ${answer}`)

const RETRY = 'adds a retry'
const TIMEOUT = 'raises a timeout'
const SKIP = 'adds a skip'
const SERIAL = 'serialises a suite'
const EXCLUDE = 'excludes tests'

describe('settings in Python, Go, Rust and Java', () => {
  it.each([
    [RETRY, PY, '@pytest.mark.flaky(reruns=3)'],
    [RETRY, PY, 'options = {"retries": 3}'],
    [RETRY, PY, 'subprocess.run(["pytest", "--reruns=3"])'],
    [RETRY, PY, '@retry()'],
    [RETRY, GO, 'client.MaxRetries = 3'],
    [RETRY, GO, '		MaxRetries: 5,'],
    [RETRY, RUST, '        .max_retries(3)'],
    [RETRY, JAVA, '    int maxRetries = 3;'],
    [TIMEOUT, PY, 'client.get(url, timeout=30)'],
    [TIMEOUT, PY, 'self.timeout: int = 5'],
    [TIMEOUT, PY, 'timeout *= 2'],
    [TIMEOUT, PY, 'run("TEST_TIMEOUT=60 pytest")'],
    [TIMEOUT, PY, 'run("pytest --timeout 60")'],
    [TIMEOUT, GO, 'ctx, cancel := context.WithTimeout(ctx, 5*time.Second)'],
    [TIMEOUT, RUST, '        .timeout(Duration::from_secs(60))'],
    [TIMEOUT, JAVA, '    @Test(timeout = 500)'],
    [SKIP, PY, '@pytest.mark.skipif(True, reason="slow")'],
    [SKIP, PY, '    pytest.xfail("slow")'],
    [SKIP, PY, 'case = {"skip": "slow"}'],
    [SKIP, PY, 'name = f"{pytest.skip(\'slow\')}"'],
    [SKIP, GO, '	t.Skipf("slow")'],
    [SKIP, RUST, '#[ignore = "slow"]'],
    [SKIP, JAVA, '    @Disabled("slow")'],
    [SERIAL, PY, 'config = {"workers": 1}'],
    [SERIAL, PY, 'run(fullyParallel=False)'],
    [SERIAL, PY, 'run(singleThread=True)'],
    [SERIAL, PY, 'run(mode="serial")'],
    [SERIAL, RUST, '    cmd.arg("--test-threads=1");'],
    [EXCLUDE, 'tests/conftest.py', 'collect_ignore = ["test_b.py"]'],
    [EXCLUDE, 'tests/conftest.py', 'args = "--deselect test_b.py"'],
  ])('asks whether it %s in %s: %s', (rule, path, text) => {
    expect(found(path, [`+${text}`])).toEqual([`${rule} at 1: uncertain`])
  })

  it.each([
    [PY, '# retries: 3, timeout: 60, @pytest.mark.skip'],
    [GO, '// t.Skip("x") timeout: 5'],
    [RUST, '/* #[ignore] max_retries: 3 */'],
    [JAVA, '// @Disabled timeout = 5'],
    [PY, 'assert client.timeout == 30'],
    [PY, 'if self.timeout:'],
    [PY, 'retries'],
    [PY, 'retries ='],
    [PY, 'retries = 0'],
    [PY, 'run(retries=None)'],
    [PY, 'print("@pytest.mark.skip")'],
    [PY, 'pool(workers=2)'],
    [PY, 'skip = check(default="yes")'],
    [PY, 'workers(1)'],
    [PY, 'def test_timeout(client):'],
    [RUST, 'assert_eq!(op.retry, Retry::Bounded);'],
    [RUST, 'let first = it.skip(1);'],
    [RUST, 'assert_eq!(b.timeout(), limit);'],
    [GO, 'case <-timeout:'],
  ])('finds nothing in %s: %s', (path, text) => {
    expect(found(path, [`+${text}`])).toEqual([])
  })

  it.each([
    ['a lowered value', PY, ['-get(timeout=60)', '+get(timeout=30)']],
    ['a comment added to it', PY, ['-get(retries=3)', '+get(retries=3)  # flaky']],
    [
      'one of two lowered values',
      PY,
      ['-f(timeout=60, read_timeout=5)', '+f(timeout=30, read_timeout=5)'],
    ],
    ['one of two lowered counts', PY, ['-f(retries=5, reruns=2)', '+f(retries=3, reruns=2)']],
    ['the statement below a condition', PY, ['+if timeout:', '+    x = 5']],
    ['a lowered value below its name', PY, [' f(timeout=', '-  60,', '+  30,']],
  ])('finds nothing in %s', (_name, path, lines) => {
    expect(found(path, lines)).toEqual([])
  })

  it('shows the classifier the value a line replaced', () => {
    const [hit] = scan(PY, ['-get(timeout=30)', '+get(timeout=60)  # slow'])
    expect(hit).toMatchObject({ answer: 'uncertain' })
    expect(hitInputText(hit!)).toContain('-get(timeout=30)\n+get(timeout=60)  # slow')
  })

  it.each([
    ['below the name', ['+f(timeout=', '+  60,', '+)'], 2],
    ['below its type', ['+timeout: int = (', '+  60)'], 1],
    ['below a typed name', ['+TIMEOUT: Duration =', '+  from_secs(600);'], 2],
    ['below a name that changed alone', ['+f(timeout=', '   60,', ' )'], 1],
    ['of several lines', ['+f(timeout=max(', '+  60,', '+  b))'], 1],
    ['followed by another statement', ['+timeout = 60', '+start()'], 1],
    ['multiplied on the next line', ['+f(timeout=5', '+  * 60)'], 1],
    ['of a call, below its name', [' wait_timeout(', '   lambda: f({"a": 1}),', '+  60,', ' )'], 3],
  ])('reads a value %s', (_name, lines, at) => {
    expect(found(PY, lines)).toEqual([`${TIMEOUT} at ${at}: uncertain`])
  })

  it.each([
    [RETRY, PY, [' o = {', '+    "retries":', '+        3,', ' }'], 3],
    [RETRY, GO, [' o := Opts{', '+	MaxRetries:', '+		3,', ' }'], 3],
    [RETRY, PY, [' o = {"a": 1, "retries":', '+  3}'], 2],
    [TIMEOUT, PY, ['-  timeout=10', '+  timeout=5', '+  * 60', ' )'], 1],
    [SERIAL, GO, ['+	c.workers = 1', '+	*done = true'], 1],
    [SERIAL, PY, [' f(a)', '+workers = 1', '+*a, b = c'], 2],
  ])('%s in %s where a line ends after its name or value', (rule, path, lines, at) => {
    expect(found(path, lines)).toEqual([`${rule} at ${at}: uncertain`])
  })

  it('does not read a number in a block passed to a call as its timeout', () => {
    const lines = [' with_timeout(|| {', '+    check(7);', ' }, limit);']
    expect(found(RUST, lines)).toEqual([])
  })

  it.each([
    ['starts inside a string', [' old text', ' """', '+get(timeout=60)', ' x = """a"""'], 3],
    ['closes one string and opens another', [' a', ' """', '+@pytest.mark.skip', ' b = """'], 3],
    ['has a string of several lines', [' run("""', '+pytest --timeout 60', ' """)'], 2],
  ])('reads a hunk that %s', (_name, lines, at) => {
    expect(scan(PY, lines)).toMatchObject([{ line: at, answer: 'uncertain' }])
  })

  it('reads a string that an error may have paired wrong as code too', () => {
    const lines = [' )) "', '+#[ignore]', ' fn a() { b("x") }']
    expect(found(RUST, lines)).toEqual([`${SKIP} at 2: uncertain`])
  })

  it.each([
    [RETRY, 'retries: 3 ! `'],
    [TIMEOUT, 'timeout: 30 ! `'],
    [SKIP, '@pytest.mark.skip ! `'],
  ])('matches the text of a line the parser made no token of: %s', (rule, text) => {
    expect(found(PY, [`+${text}`])).toEqual([`${rule} at 1: uncertain`])
  })

  it('escalates in a file that decides merges', () => {
    expect(found('.claude/classifiers/test/test_a.py', ['+get(retries=3)'])).toContain(
      `${RETRY} at 1: escalate`,
    )
  })

  it('reads 10,000 settings and calls that never close', () => {
    const calls = Array.from({ length: 5_000 }, () => '+with_timeout(')
    const settings = Array.from({ length: 5_000 }, (_, i) => `+get(${i}, timeout=5)`)
    expect(scan(PY, [...settings, ...calls]).length).toBeGreaterThanOrEqual(5_000)
  })
})
