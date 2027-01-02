import type { Verdict } from './types.js'

/**
 * What a changed protected file takes where no rule applies to it: one person other than the
 * author, no bot, and no merge by the supervisor.
 */
export const PROTECTED_BASELINE: Verdict = {
  claude: 'comments',
  seats: [{ count: 1, from: ['humans', '!pr/authors', '!pr/opened_by'] }],
}
