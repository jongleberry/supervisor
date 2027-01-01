import { describe, expect, it } from 'vitest'
import { scanDiff, type CheckName } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const scan = (check: CheckName, ...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), [check]).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )
const human = (...files: Parameters<typeof diffOf>) => scan('always-human', ...files)

describe('rm of a temp path the script made', () => {
  const made = '+tmp=$(mktemp)'
  it.each([
    ['rm -f "$tmp"', ['+rm -f "$tmp"']],
    ['a trap', ['+trap \'rm -f "$tmp"\' EXIT']],
    ['braces and several targets', ['+rm -rf "${tmp}" $tmp/sub']],
    ['the option terminator', ['+rm -rf -- "$tmp"']],
    ['a redirect, after other text', ['+é="日本"; rm -rf "$tmp"/a.b/ >/dev/null 2>&1']],
    ['an option after the target', ['+[ -d "$tmp" ] && rm "$tmp" -rf']],
    ['a command substitution', ['+out="$(rm -rf "$tmp")"']],
    ['unread text on another line', ['+rm -rf "$tmp"', "+it's"]],
    ['a hunk that starts and ends inside a block', ['+;;', '+rm -rf "$tmp"', '+if true; then']],
  ])('stays clean for %s', (_name, lines) => {
    expect(human({ path: 'scripts/run.sh', lines: [made, ...lines] })).toEqual([])
  })

  it('reads a mktemp in the context around the change', () => {
    expect(
      human({ path: 'scripts/run.sh', lines: ['+echo hi', ' tmp=`mktemp -d`', '+rm -rf $tmp'] }),
    ).toEqual([])
  })

  it.each([
    ['a path not made by mktemp', ['+rm -f "$other"']],
    ['a plain path', ['+rm -rf build']],
    ['a mix of targets', ['+rm -f "$tmp" build']],
    ['a path that climbs out', ['+rm -rf "$tmp/../x"']],
    ['a quoted non-temp target after a temp one', ['+rm -rf "$tmp" \'/srv/data\'']],
    ['a quoted non-temp target in a trap', ['+trap \'rm -rf "$tmp" /srv/data\' EXIT']],
    ['a trap with a quoted extra target', ['+trap \'rm -rf "$tmp" "/srv/data"\' EXIT']],
    ['a trap whose handler is not quoted as expected', ['+trap rm -rf "$tmp" /srv/data EXIT']],
    ['no target', ['+rm -f']],
    ['a glob', ['+rm -rf "$tmp"/*']],
    ['part of the variable', ['+rm -rf "${tmp%/*}"']],
    ['a path before the variable', ['+rm -rf /srv/$tmp']],
    ['two variables in one target', ['+rm -rf "$tmp$other"']],
    ['a command that runs rm', ['+sudo rm -rf "$tmp"']],
    ['a target on the next line', ['+rm -rf "$tmp" \\', '+  /srv/data']],
    ['a trap of several lines', ['+trap \'rm -rf "$tmp"', "+' EXIT"]],
    ['a trap the parser cannot read', ['+trap \'rm -rf "$tmp"; (echo "a\' EXIT']],
    ['unread text on the same line', ['+rm -rf "$tmp" (/srv/data']],
    ['unread text that names the variable', ['+rm -rf "$tmp"', "+it's tmp=/srv"]],
    ['a dash-named operand after the option terminator', ['+rm -rf -- "$tmp" -cache']],
    ['a delete in a variable set for the rm', ['+out="$(rm -rf /srv/data)" rm -rf "$tmp"']],
    ['a delete in an option', ['+rm -rf "$tmp" --interactive="$(rm -rf /srv/data)"']],
    [
      'a delete after nested temp deletes',
      ['+out="$(rm -rf "$tmp")" rm -rf "$tmp"; rm -rf /srv/data'],
    ],
    ['a delete next to it', ['+rm -f "$tmp"; psql -c "DELETE FROM users"']],
  ])('still fires for %s', (_name, lines) => {
    expect(human({ path: 'scripts/run.sh', lines: [made, ...lines] })).toEqual([
      'irreversible delete scripts/run.sh:2',
    ])
  })

  it.each([
    'tmp=/srv/data',
    'tmp="$tmp/../x"',
    'tmp+=/../x',
    'tmp=$(mktemp -d)/../x',
    'tmp=$(mktemp -d | tr a b)',
    'tmp="$(mktemp -d)$other"',
    'tmp=$(pwd)',
    'for tmp in /srv/*; do echo; done',
    'read -r tmp',
    'read -r "tmp"',
    'read -r t\\mp',
    "printf -v 'tmp' /srv",
    'printf -vtmp /srv',
    'builtin read -r tmp',
    ': "${tmp:=/srv}"',
    "eval 'tmp=/srv/data'",
    'eval tmp=/srv/data',
    'builtin eval x=1\\; tmp+=/../x',
  ])('still fires after %s', (assign) => {
    expect(
      human({ path: 'scripts/run.sh', lines: [made, `+${assign}`, '+rm -rf "$tmp"'] }),
    ).toEqual(['irreversible delete scripts/run.sh:3'])
  })

  it('still fires with no mktemp in the file', () => {
    expect(human({ path: 'scripts/run.sh', lines: ['+rm -f "$tmp"'] })).toEqual([
      'irreversible delete scripts/run.sh:1',
    ])
  })

  it('allows a setter that only reads the variable', () => {
    const lines = [made, '+printf "%s" "$tmp"', '+read -r line <"$tmp"', '+rm -f "$tmp"']
    expect(human({ path: 'scripts/run.sh', lines })).toEqual([])
  })

  it('allows a declaration with no value, and a default that is only read', () => {
    const lines = ['+local tmp', '+tmp="$(mktemp -d)"', '+echo "${tmp:-none}"', '+rm -rf "$tmp"']
    expect(human({ path: 'bin/run', lines })).toEqual([])
  })

  it('does not trust an assignment inside a string', () => {
    const lines = ["+echo 'tmp=$(mktemp)'", '+rm -rf "$tmp"']
    expect(human({ path: 'scripts/run.bash', lines })).toHaveLength(1)
  })

  const twoHunks = (first: string[], second: string) =>
    scanDiff(`${diffOf({ path: 'scripts/run.sh', lines: first })}@@ -40,0 +40,1 @@\n+${second}\n`, [
      'always-human',
    ]).map((hit) => hit.line)

  it.each(['work=/srv/data', 'read -r work', "eval 'work=/srv/data'", "it's work=/srv"])(
    'still fires when another hunk has %s',
    (assign) => {
      expect(twoHunks(['+work=$(mktemp -d)', '+trap \'rm -rf "$work"\' EXIT'], assign)).toEqual([2])
    },
  )

  it('reads a mktemp in another hunk', () => {
    expect(twoHunks(['+work=$(mktemp -d)'], 'rm -rf "$work"')).toEqual([])
  })

  it.each(['scripts/deploy.prod.sh', 'test.e2e.bash', 'bin/deploy', '.hidden.sh'])(
    'reads %s as a shell script',
    (path) => {
      expect(human({ path, lines: [made, '+rm -rf "$tmp"'] })).toEqual([])
    },
  )

  it.each(['src/run.py', 'Dockerfile', 'docker/Containerfile', 'Makefile'])(
    'still fires in %s, which is not a shell script',
    (path) => {
      expect(human({ path, lines: [made, '+rm -rf "$tmp"'] })).toHaveLength(1)
    },
  )
})
