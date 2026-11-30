import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export interface WaitOptions {
  name: string
  version: string
  registry?: string
  intervalMs?: number
  timeoutMs?: number
  attemptTimeoutMs?: number
  fetchFn?: typeof fetch
  sleep?: (ms: number) => Promise<unknown>
  now?: () => number
  log?: (line: string) => void
}

/** Why the version is not installable yet, or `undefined` once the registry lists it and its tarball serves. */
async function pending(
  name: string,
  version: string,
  registry: string,
  fetchFn: typeof fetch,
  attemptTimeoutMs: number,
): Promise<string | undefined> {
  // One signal bounds the lookup, its body read and the tarball request together.
  const signal = AbortSignal.timeout(attemptTimeoutMs)
  const res = await fetchFn(`${registry}/${name.replace('/', '%2F')}/${version}`, { signal })
  if (!res.ok) return `registry has not listed ${name}@${version} (HTTP ${res.status})`
  const tarball = ((await res.json()) as { dist?: { tarball?: string } }).dist?.tarball
  if (!tarball) return `registry lists ${name}@${version} without a tarball URL`
  const head = await fetchFn(tarball, { method: 'HEAD', signal })
  return head.status === 200
    ? undefined
    : `tarball ${tarball} is not serving yet (HTTP ${head.status})`
}

/** Polls until the registry lists the version and its tarball URL serves; throws after `timeoutMs`. */
export async function waitForTarball(options: WaitOptions): Promise<void> {
  const { name, version } = options
  const registry = options.registry ?? 'https://registry.npmjs.org'
  const intervalMs = options.intervalMs ?? 20_000
  const timeoutMs = options.timeoutMs ?? 600_000
  const attemptTimeoutMs = options.attemptTimeoutMs ?? 15_000
  const fetchFn = options.fetchFn ?? fetch
  const sleep = options.sleep ?? delay
  const now = options.now ?? Date.now
  const log = options.log ?? console.log
  const deadline = now() + timeoutMs
  for (;;) {
    let reason: string | undefined
    try {
      reason = await pending(name, version, registry, fetchFn, attemptTimeoutMs)
    } catch (err) {
      reason = `request failed: ${err instanceof Error ? err.message : String(err)}`
    }
    if (reason === undefined) {
      log(`tarball check passed: ${name}@${version} is listed and its tarball serves`)
      return
    }
    const remaining = deadline - now()
    if (remaining <= 0) {
      throw new Error(
        `${name}@${version} was not installable within ${timeoutMs / 1000}s: ${reason}`,
      )
    }
    log(`waiting: ${reason}`)
    await sleep(Math.min(intervalMs, remaining))
  }
}

if (import.meta.main) {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { name: string; version: string }
  try {
    await waitForTarball({ name: pkg.name, version: pkg.version })
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}
