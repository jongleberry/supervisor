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
})
