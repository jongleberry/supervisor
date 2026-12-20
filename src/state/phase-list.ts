import { isSweepPhase, type SweepPhase } from '../config/phases.js'
import { UsageError } from './context.js'

/** Parse `--phases A,G2` into distinct phases; undefined when the option is absent. */
export function parsePhases(text: string | undefined): SweepPhase[] | undefined {
  if (text === undefined) {
    return undefined
  }
  const names = text.split(',').map((name) => name.trim())
  const bad = names.find((name) => !isSweepPhase(name))
  if (bad !== undefined) {
    throw new UsageError(
      `--phases: ${JSON.stringify(bad)} is not a sweep phase (A-G, G2, G3, G4, J, P)`,
    )
  }
  return [...new Set(names as SweepPhase[])]
}
