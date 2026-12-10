/** The sweep phases a `phaseSchedules` entry or a `--phases` argument may name (Phase H always runs). */
export const SWEEP_PHASES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'G2', 'G3', 'P'] as const

export type SweepPhase = (typeof SWEEP_PHASES)[number]

/** True when the text names a sweep phase. */
export function isSweepPhase(text: string): text is SweepPhase {
  return (SWEEP_PHASES as readonly string[]).includes(text)
}
