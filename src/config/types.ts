import type { AlwaysHumanExclusion } from '../diffcheck/exclusions.js'
import type { SweepPhase } from './phases.js'

export interface Scope {
  owner: string
  kind: 'org' | 'user'
  repos: '*' | string[]
  excludeForks?: boolean
  excludedRepos?: string[]
  mode?: 'enforce' | 'report'
  provenance?: { fields: string[] }
  prAudit?: { routePatterns?: string[]; remainingIssueLimit?: number }
  taxonomy?: { projectByRepo?: Record<string, string>; sensitiveIssueRepo?: string }
  checkoutRoot?: string
}

export interface StaleRuns {
  olderThan?: string
  cancelAfter?: string
}

export interface ScheduledPrompts {
  glob?: string
  prWrapper?: string
  issueWrapper?: string
  issueMarker?: string
  quota?: number
  history?: number
}

export interface EventWait {
  /** @deprecated Ignored; supervisor reads relay events with its bundled hook-harness client. */
  hookHarness?: string
  timeout?: string
  advance?: boolean
  updateCheckDelay?: string
  updateCheck?: 'on' | 'off'
  /** Commit status contexts whose failures the wait reports; empty or absent watches none. */
  statusContexts?: string[]
  /** Deployment environments whose failures the wait reports; empty or absent watches none. */
  deploymentEnvironments?: string[]
}

export interface Labels {
  /** @deprecated Ignored; Phase B and default PR triage select open PRs by their provenance section. */
  automation?: string
  needsHuman?: string
  /** Label Phase F puts on the issues it files; defaults to `follow-up`. */
  followUp?: string
  /** Label a scheduled prompt's draft PR carries so a rerun finds it; defaults to `scheduled prompt`. */
  scheduledPrompt?: string
}

export interface SweepCap {
  issues?: number
  dispatches?: number
}

/** The configuration file as written; `schemas/config.json` is the source of truth. */
export interface SupervisorConfig {
  scopes: Scope[]
  provenance: { fields: string[] }
  mergeAuthority: {
    policy: string
    policyEngine: 'supervisor' | 'claude-approvals' | 'compare'
    /** @deprecated Ignored; a merge always needs an attended session. */
    attendedOnly?: boolean
    hosts: string[]
    models: string[]
    requiredAlwaysHuman?: Array<{ name: string; samples: string[] }>
    /** Rule `purpose` strings that report "would have merged" instead of enforcing. */
    shadowRules?: string[]
    /** GitHub Apps whose stale change requests ready-and-merge may dismiss. */
    dismissStaleBotReviews?: string[]
    /**
     * Per-repository carve-outs for built-in always-human content rules (`lock or isolation level`,
     * `irreversible delete`): hits of the rule on files matching a glob do not block. Path rules,
     * secret rules and CI rules cannot be listed.
     */
    alwaysHumanExclusions?: AlwaysHumanExclusion[]
  }
  finalReview: {
    request: Array<'session' | 'label'>
    label?: string
    reviewer?: string
    status?: string
  }
  harness: string
  /** @deprecated Ignored; comment commands are authorized live by collaborator permission. */
  trustedLogins?: string[]
  stateDir?: string
  modelTiers?: { mechanical?: string; implementation?: string; review?: string }
  labels?: Labels
  escalationChannel?: string
  dependencyBot?: { author?: string; openPullRequestLimit?: number }
  lockfileDedupe?: { author?: string; branch?: string; workflow?: string }
  dispatchTargets?: Record<string, unknown>
  fallbackCron?: string
  /** A 5-field cron per sweep phase that runs on its own schedule; other phases run on `fallbackCron`. */
  phaseSchedules?: Partial<Record<SweepPhase, string>>
  lateReviewDays?: number
  /** Deprecated and ignored. */
  fullRescanDays?: number
  layerCap?: number
  sweepCap?: SweepCap
  scheduledPrompts?: ScheduledPrompts
  staleRuns?: false | StaleRuns
  eventWait?: EventWait
  flake?: { closeAfterGreenRuns?: number }
  ci?: { retentionDays?: number; rateLimitFloor?: number }
  distill?: { sessionDays?: number; archive?: boolean }
  failureJournal?: FailureJournal
}

/** Phase J's settings; the sweep skill reads them and fills the documented defaults. */
export interface FailureJournal {
  classifier: string
  localHost: string
  hosts?: string[]
  checkpoint?: string
  groupCap?: number
  minSessions?: number
}

/** The configuration after `~/` expansion, with documented defaults filled in (not Phase J's). */
export interface LoopConfig extends Omit<SupervisorConfig, 'trustedLogins' | 'mergeAuthority'> {
  mergeAuthority: Omit<SupervisorConfig['mergeAuthority'], 'attendedOnly'>
  fallbackCron: string
  lateReviewDays: number
  layerCap: number
  sweepCap: Required<SweepCap>
  scheduledPrompts?: ScheduledPrompts & { quota: number; history: number }
  staleRuns: false | Required<StaleRuns>
  labels?: Omit<Labels, 'automation'>
  eventWait: Required<Omit<EventWait, 'hookHarness'>>
  flake: Required<NonNullable<SupervisorConfig['flake']>>
  ci: Required<NonNullable<SupervisorConfig['ci']>>
}

/**
 * One class of path that must always go to a person. Two globs cannot be compared directly, so a
 * requirement lists sample paths, and it is met when an always-human rule matches every sample.
 */
export interface AlwaysHumanRequirement {
  name: string
  samples: readonly string[]
}
