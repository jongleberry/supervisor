import { describe, expect, it } from 'vitest'
import { hitBlockers, scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const TOKEN = `ghp_${'a'.repeat(36)}`
const KEY_LINE = '-----BEGIN RSA PRIVATE KEY-----'

const everything = (hits: ReturnType<typeof scanDiff>) =>
  JSON.stringify(hits) + hitBlockers(hits).join('\n')

describe('a secret never appears in any hit', () => {
  it('masks it on a line that also trips an always-human rule', () => {
    const line = `+    run: git push --force https://x:${TOKEN}@example.test/o/r`
    const hits = scanDiff(diffOf({ path: 'src/deploy.sh', lines: [line] }), ['always-human'])
    expect(hits.map((hit) => hit.rule).sort()).toEqual(['irreversible delete', 'secret token'])
    expect(hits.every((hit) => hit.text?.includes('[redacted]'))).toBe(true)
    expect(everything(hits)).not.toContain(TOKEN)
    expect(everything(hits)).not.toContain('a'.repeat(20))
  })

  it('masks it on a line that trips a trade-off rule', () => {
    const line = `+  retries: 3, // ${TOKEN}`
    const hits = scanDiff(diffOf({ path: 'vitest.config.ts', lines: [line] }), ['tradeoff'])
    expect(hits.map((hit) => hit.rule)).toEqual(['adds a retry'])
    expect(hits[0]!.text).toBe('+retries: 3, // [redacted]')
    expect(everything(hits)).not.toContain(TOKEN)
  })

  it('masks it in the removed line a raised timeout reports', () => {
    const lines = [`-  testTimeout: 5000, // ${TOKEN}`, '+  testTimeout: 30000,']
    const hits = scanDiff(diffOf({ path: 'vitest.config.ts', lines }), ['tradeoff'])
    expect(hits).toHaveLength(1)
    expect(everything(hits)).not.toContain('ghp_')
  })

  it('masks a literal and a private key header, and masks before it cuts the line', () => {
    const literal = "+const apiKey = 'abcdefghijklmnop' // DROP TABLE users"
    const long = `+${'x'.repeat(100)} ${TOKEN} DROP TABLE users`
    const lines = [literal, `+${KEY_LINE} TRUNCATE TABLE users`, long]
    const hits = scanDiff(diffOf({ path: 'src/k.ts', lines }), ['always-human'])
    expect(hits).toHaveLength(6)
    expect(everything(hits)).not.toMatch(/abcdefghijklmnop|PRIVATE KEY|ghp_/)
    expect(everything(hits)).not.toContain('a'.repeat(10))
  })

  it.each([
    ['JSON', 'src/c.json', '+  "apiKey": "abcdefghijklmnop",'],
    ['a JSON password', 'src/c.json', '+  "password": "hunter2hunter2hunter2"'],
    ['YAML', 'src/c.yml', "+password: 'abcdefghijklmnop'"],
    ['a quoted YAML key', 'src/c.yml', '+"token": "abcdefghijklmnop"'],
    ['a quoted TS key', 'src/c.ts', "+  'secret': 'abcdefghijklmnop',"],
  ])('flags and masks a quoted key in %s', (_name, path, line) => {
    const hits = scanDiff(diffOf({ path, lines: [line] }), ['always-human'])
    expect(hits.map((hit) => hit.rule)).toEqual(['secret literal'])
    expect(hits[0]!.text).toContain('[redacted]')
    expect(everything(hits)).not.toMatch(/abcdefghijklmnop|hunter2/)
  })

  it.each([
    ['GITHUB_TOKEN = "abcdefghijklmnop"'],
    ['DB_PASSWORD: "abcdefghijklmnop"'],
    ['client_secret="abcdefghijklmnop"'],
    ['MY_API_KEY = "abcdefghijklmnop"'],
    ['AWS_SECRET_ACCESS_KEY="abcdefghijklmnop"'],
    ["const apiToken = 'abcdefghijklmnop'"],
    ["const clientSecret = 'abcdefghijklmnop'"],
    ['"GITHUB_TOKEN": "abcdefghijklmnop"'],
  ])('flags and masks a prefixed or camelCase key: %s', (line) => {
    const hits = scanDiff(diffOf({ path: 'src/c.ts', lines: [`+${line}`] }), ['always-human'])
    expect(hits.map((hit) => hit.rule)).toEqual(['secret literal'])
    expect(hits[0]!.text).toContain('[redacted]')
    expect(everything(hits)).not.toContain('abcdefghijklmnop')
  })

  it.each([
    ['a short value', 'MY_TOKEN = "abc"'],
    ['an unquoted value', 'GITHUB_TOKEN = process.env.GITHUB_TOKEN'],
    ['a value with a space', 'DB_PASSWORD: "not a real secret value"'],
    ['no keyword', 'MY_NAME = "abcdefghijklmnop"'],
  ])('does not flag %s', (_name, line) => {
    expect(scanDiff(diffOf({ path: 'src/c.ts', lines: [`+${line}`] }), ['always-human'])).toEqual(
      [],
    )
  })

  it('scans a line of repeated keywords without a hit', () => {
    const line = `+${'token'.repeat(1990)} = x`
    expect(scanDiff(diffOf({ path: 'src/c.ts', lines: [line] }), ['always-human'])).toEqual([])
  })

  it('flags an unquoted assignment and masks it on a line another rule trips on', () => {
    const line = '+DB_PASSWORD=hunter2hunter2 psql -c "DROP TABLE x"'
    const hits = scanDiff(diffOf({ path: 'src/run.sh', lines: [line] }), ['always-human'])
    expect(hits.map((hit) => hit.rule).sort()).toEqual(['irreversible delete', 'secret assignment'])
    expect(hits.every((hit) => hit.text?.includes('[redacted]'))).toBe(true)
    expect(everything(hits)).not.toContain('hunter2')
  })

  it('masks an unquoted value to the end of the shell word, quotes included', () => {
    const line = `+DB_PASSWORD=abcdefgh'ijklmnop' psql -c "DROP TABLE x"`
    const hits = scanDiff(diffOf({ path: 'src/run.sh', lines: [line] }), ['always-human'])
    expect(hits.map((hit) => hit.rule).sort()).toEqual(['irreversible delete', 'secret assignment'])
    expect(everything(hits)).not.toMatch(/abcdefgh|ijklmnop/)
    expect(hits[0]!.text).toBe(`+[redacted] psql -c "DROP TABLE x"`)
  })

  it('masks a prefixed PASSWORD name and a quoted space inside the shell word', () => {
    const lines = [
      '+PGPASSWORD=hunter2hunter2 psql -c "DROP TABLE x"',
      `+DB_PASSWORD=abcdefgh'ijkl mnop' psql -c "DROP TABLE x"`,
    ]
    for (const line of lines) {
      const hits = scanDiff(diffOf({ path: 'src/run.sh', lines: [line] }), ['always-human'])
      expect(hits.map((hit) => hit.rule).sort()).toEqual([
        'irreversible delete',
        'secret assignment',
      ])
      expect(hits[0]!.text).toBe('+[redacted] psql -c "DROP TABLE x"')
      expect(everything(hits)).not.toMatch(/hunter2|abcdefgh|ijkl|mnop/)
    }
  })

  it('flags a short word with a quoted space, and not a short word before a quote', () => {
    const run = (line: string) =>
      scanDiff(diffOf({ path: 'src/run.sh', lines: [line] }), ['always-human'])
    const hits = run(`+DB_PASSWORD=abc'd efghijk'`)
    expect(hits.map((hit) => hit.rule)).toEqual(['secret assignment'])
    expect(hits[0]!.text).toBe('+[redacted]')
    expect(run(`+DB_PASSWORD=short psql -c "x"`)).toEqual([])
  })

  it('flags a value whose quote comes before the eighth character', () => {
    const hits = scanDiff(diffOf({ path: 'src/run.sh', lines: [`+DB_PASSWORD=abc'defghijkl'`] }), [
      'always-human',
    ])
    expect(hits.map((hit) => hit.rule)).toEqual(['secret assignment'])
    expect(hits[0]!.text).toBe('+[redacted]')
  })

  it.each([
    ['a bare name', 'TOKEN=abcdefghijkl'],
    ['a .env line', 'API_KEY=abcdefgh12345678'],
    ['a bare KEY', 'KEY=abcdefgh'],
    ['a prefixed SECRET', 'DBSECRET=abcdefghijkl'],
    ['a prefixed TOKEN', 'GHTOKEN=abcdefghijkl'],
    ['a GITHUB_TOKEN', 'GITHUB_TOKEN=abcdefghijkl'],
  ])('flags %s', (_name, line) => {
    const hits = scanDiff(diffOf({ path: 'src/run.sh', lines: [`+${line}`] }), ['always-human'])
    expect(hits.map((hit) => hit.rule)).toEqual(['secret assignment'])
  })

  it.each([
    ['a shell reference', 'PASSWORD=$PASSWORD'],
    ['a braced reference', 'DB_PASSWORD=${DB_PASSWORD}'],
    ['a workflow secret', 'GITHUB_TOKEN=${{ secrets.X }}'],
    ['an empty value', 'DB_PASSWORD= psql'],
    ['a short value', 'DB_PASSWORD=short'],
    ['a name that only ends in a keyword', 'MONKEY=abcdefgh'],
    ['another name that ends in a keyword', 'TURKEY=abcdefghijkl'],
    ['a comparison', 'if API_KEY==abcdefghijkl'],
    ['ordinary code', "const tokenKey = 'x'; if (tokenKey === other) run()"],
  ])('does not flag %s', (_name, line) => {
    const hits = scanDiff(diffOf({ path: 'src/run.sh', lines: [`+${line}`] }), ['always-human'])
    expect(hits).toEqual([])
  })

  it('masks a quoted-key value on a line another rule trips on', () => {
    const line = '+  "apiKey": "abcdefghijklmnop", "cmd": "DROP TABLE users"'
    const hits = scanDiff(diffOf({ path: 'src/c.json', lines: [line] }), ['always-human'])
    expect(hits.map((hit) => hit.rule).sort()).toEqual(['irreversible delete', 'secret literal'])
    expect(everything(hits)).not.toContain('abcdefghijklmnop')
  })
})
