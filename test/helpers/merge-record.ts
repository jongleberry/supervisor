import { makeLoop, type Loop } from './loop.js'
import {
  fakeGh,
  file,
  fixture,
  HEAD,
  policyDir,
  review as reviewOf,
  REVIEWER,
  type GhFixture,
} from './pull.js'

export const PR = 'example-org/example-repo#7'
export const WHO = ['--review', 'reviewer-login approved', '--always-human', 'clear, checker-login']
export const review = { status: 'complete', value: 'pass', level: 'quick' }
/** The reviewer bot's final review of HEAD, as GitHub holds it. */
export const finalReview = {
  ...reviewOf(REVIEWER, 'COMMENTED'),
  body: `<!-- final-review sha=${HEAD} verdict=Approve effort=low -->`,
}
export const docs = () => fixture({ files: [file('docs/guide.md')], reviews: [finalReview] })

/** A loop whose config names the pull-facts policy directory. */
export async function policyLoop(): Promise<Loop> {
  return await makeLoop({
    mergeAuthority: {
      policy: policyDir('pull-facts'),
      policyEngine: 'supervisor',
      attendedOnly: true,
      hosts: ['workstation-1'],
      models: ['claude-sonnet'],
    },
  })
}

/** Run `state merge-record`, which checks the pull request itself from a fixture of GitHub. */
export async function record(
  loop: Loop,
  gh: GhFixture,
  extra: string[] = [],
  head = HEAD,
  during: () => Promise<void> = async () => {},
) {
  const { run, calls } = fakeGh(gh)
  const flags = ['--pr', PR, '--head', head, ...WHO, ...extra]
  const shepherdStatus = async () => {
    await during()
    if (gh.shepherd instanceof Error) throw gh.shepherd
    return gh.shepherd
  }
  const result = await loop.cli(['state', 'merge-record', ...flags], run, undefined, {
    shepherdStatus,
  })
  return { ...result, calls }
}
