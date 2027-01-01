import { expect, it, vi } from 'vitest'
import { hitsFor } from './helpers/diff.js'

// A platform with no prebuilt parser, such as 32-bit Linux.
vi.mock('@ast-grep/napi', async (original) => ({
  ...(await original<typeof import('@ast-grep/napi')>()),
  registerDynamicLanguage: () => {
    throw new Error('No parser found')
  },
}))

it('reports an rm of a temp path, which nothing proves without the grammar', () => {
  const lines = ['+tmp=$(mktemp)', '+rm -rf "$tmp"']
  expect(hitsFor('always-human', { path: 'run.sh', lines })).toHaveLength(1)
})
