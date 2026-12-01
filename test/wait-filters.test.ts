import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { validateConfigData } from '../src/cli/config-validate.js'
import { compact } from '../src/wait/events.js'
import { waitFilters } from '../src/wait/filters.js'

const base = { timeout: '2h', advance: false, updateCheckDelay: '10m', updateCheck: 'on' as const }
const examplePath = new URL('../examples/config.example.json', import.meta.url)

describe('waitFilters', () => {
  it('watches main-branch workflow failures and closed pull requests by default', () => {
    expect(waitFilters({ ...base, statusContexts: [], deploymentEnvironments: [] })).toEqual([
      { event: 'workflow_run', action: 'completed', conclusion: 'failure', branch: 'main' },
      { event: 'pull_request', action: 'closed' },
    ])
  })

  it('adds a status failure filter for the configured contexts only', () => {
    const filters = waitFilters({
      ...base,
      statusContexts: ['ci/example: build', 'ci/example: lint'],
      deploymentEnvironments: [],
    })
    expect(filters).toHaveLength(3)
    expect(filters[2]).toEqual({
      event: 'status',
      conclusion: ['failure', 'error'],
      context: ['ci/example: build', 'ci/example: lint'],
    })
  })

  it('adds a main-branch deployment failure filter for the configured environments only', () => {
    const filters = waitFilters({
      ...base,
      statusContexts: [],
      deploymentEnvironments: ['staging', 'production'],
    })
    expect(filters).toHaveLength(3)
    expect(filters[2]).toEqual({
      event: 'deployment_status',
      conclusion: ['failure', 'error'],
      branch: 'main',
      environment: ['staging', 'production'],
    })
  })

  it('prints the context and environment of an event line', () => {
    expect(compact({ id: 'a', event: 'status', context: 'ci/example: build' })).toEqual({
      id: 'a',
      event: 'status',
      context: 'ci/example: build',
    })
    expect(compact({ id: 'b', event: 'deployment_status', environment: 'staging' })).toEqual({
      id: 'b',
      event: 'deployment_status',
      environment: 'staging',
    })
  })
})

describe('occurrence ids on status and deployment lines', () => {
  it('prints the status id and the deployment and deployment-status ids from the payload', () => {
    expect(compact({ id: 'a', event: 'status', payload: { id: 11, state: 'failure' } })).toEqual({
      id: 'a',
      event: 'status',
      statusId: 11,
    })
    expect(
      compact({
        id: 'b',
        event: 'deployment_status',
        payload: { deployment: { id: 21 }, deployment_status: { id: 31 } },
      }),
    ).toEqual({ id: 'b', event: 'deployment_status', deploymentId: 21, deploymentStatusId: 31 })
  })

  it('omits an id the payload does not carry as a number', () => {
    expect(compact({ id: 'a', event: 'status' })).toEqual({ id: 'a', event: 'status' })
    expect(compact({ id: 'a', event: 'status', payload: { id: 'x' } })).toEqual({
      id: 'a',
      event: 'status',
    })
    expect(compact({ id: 'b', event: 'deployment_status', payload: { deployment: {} } })).toEqual({
      id: 'b',
      event: 'deployment_status',
    })
    expect(compact({ id: 'c', event: 'push', payload: { id: 5 } })).toEqual({
      id: 'c',
      event: 'push',
    })
  })
})

describe('eventWait.statusContexts and eventWait.deploymentEnvironments', () => {
  const example = () => JSON.parse(readFileSync(examplePath, 'utf8')) as Record<string, unknown>

  it('accepts lists of non-empty, unique strings', () => {
    const config = example()
    config.eventWait = {
      statusContexts: ['ci/example: build'],
      deploymentEnvironments: ['staging'],
    }
    expect(validateConfigData(config)).toEqual({ valid: true })
  })

  it('refuses empty, duplicate, and non-list values', () => {
    for (const eventWait of [
      { statusContexts: [''] },
      { statusContexts: ['a', 'a'] },
      { statusContexts: 'a' },
      { deploymentEnvironments: [''] },
      { deploymentEnvironments: ['staging', 'staging'] },
      { deploymentEnvironments: 'staging' },
    ]) {
      const config = example()
      config.eventWait = eventWait
      expect(validateConfigData(config).valid).toBe(false)
    }
  })
})
