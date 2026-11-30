import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Check } from './preflight-checks.js'
import { compareVersion, INSTALL_HINT, parseVersion } from './version.js'

const REGISTRY_URL = 'https://registry.npmjs.org/@jongleberry%2fsupervisor/latest'
const REGISTRY_TIMEOUT_MS = 5000
const VERSION_IN_TEXT = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/

/** Reads the latest published supervisor version; tests replace it so no registry is read. */
export type LatestVersion = () => Promise<string>

/** Reads the version of the pr-shepherd bundled with supervisor; tests replace it. */
export type BundledShepherdVersion = () => string

/** The latest `@jongleberry/supervisor` on npm, read once with a short timeout. */
export async function fetchLatestVersion(
  fetchImpl: typeof fetch,
  timeoutSignal: (ms: number) => AbortSignal,
): Promise<string> {
  const response = await fetchImpl(REGISTRY_URL, { signal: timeoutSignal(REGISTRY_TIMEOUT_MS) })
  if (!response.ok) {
    throw new Error(`the registry answered ${response.status}`)
  }
  const body = (await response.json()) as { version?: unknown }
  if (typeof body.version !== 'string') {
    throw new Error('the registry answer has no version')
  }
  return body.version
}

/** The version of the bundled pr-shepherd, from its package.json beside its entry point. */
export function readBundledShepherdVersion(): string {
  const entry = createRequire(import.meta.url).resolve('pr-shepherd')
  const raw = readFileSync(join(dirname(entry), '..', 'package.json'), 'utf8')
  return (JSON.parse(raw) as { version: string }).version
}

function note(name: string, detail: string): Check {
  return { name, ok: true, detail }
}

/** Warn, never fail, when the installed supervisor is older than the latest published one. */
export async function checkRelease(installed: Check, latestVersion: LatestVersion): Promise<Check> {
  const name = 'supervisor-release'
  // The detail starts with the version when one was read, also when it is below the minimum.
  const installedVersion = installed.detail.split(/\s/)[0]!
  const current = parseVersion(installedVersion)
  if (current === undefined) {
    return note(name, 'skipped: the installed version is unknown')
  }
  let latest: string
  try {
    latest = await latestVersion()
  } catch (error) {
    const reason = (error as Error).message.split('\n')[0]!.trim().slice(0, 200)
    return note(name, `skipped: could not read the latest release: ${reason}`)
  }
  const published = parseVersion(latest)
  if (published === undefined) {
    return note(name, `skipped: cannot parse the latest release "${latest.slice(0, 50)}"`)
  }
  if (compareVersion(current, published) >= 0) {
    return note(name, `up to date: ${installedVersion}`)
  }
  return note(
    name,
    `warning: ${installedVersion} is older than the latest release ${latest}; run: ${INSTALL_HINT}`,
  )
}

/** Warn, never fail, when the pr-shepherd on PATH is not the bundled version. */
export function checkShepherdVersion(shepherd: Check, bundled: BundledShepherdVersion): Check {
  const name = 'pr-shepherd-version'
  const onPath = shepherd.ok ? VERSION_IN_TEXT.exec(shepherd.detail)?.[0] : undefined
  if (onPath === undefined) {
    return note(name, 'skipped: the pr-shepherd version is unknown')
  }
  const bundledVersion = bundled()
  if (onPath === bundledVersion) {
    return note(name, `matches the bundled ${bundledVersion}`)
  }
  return note(
    name,
    `warning: pr-shepherd ${onPath} on PATH differs from the bundled ${bundledVersion}, and they can disagree about the same head; run: pnpm add -g pr-shepherd@${bundledVersion} (outside the sandbox, as its own command)`,
  )
}
