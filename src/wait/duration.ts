import { WaitError } from './context.js'

const UNITS: Record<string, number> = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }

/** A duration such as `90s`, `2m`, `1h`, `1d`, or bare seconds, in seconds. */
export function seconds(text: string): number {
  const match = /^(\d+)([smhd]?)$/.exec(text)
  if (!match) {
    throw new WaitError(`duration '${text}' must look like 90s, 10m, or 2h`)
  }
  return Number(match[1]) * UNITS[match[2]!]!
}
