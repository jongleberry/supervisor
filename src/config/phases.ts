/** The sweep phases a `phaseSchedules` entry or a `--phases` argument may name (Phase H always runs). */
export const SWEEP_PHASES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'G2', 'G3', 'G4', 'J', 'P'] as const

export type SweepPhase = (typeof SWEEP_PHASES)[number]

/** True when the text names a sweep phase. */
export function isSweepPhase(text: string): text is SweepPhase {
  return (SWEEP_PHASES as readonly string[]).includes(text)
}

/**
 * The phases CLI 0.5.26 knows: the only keys its schema allows in `lastPhaseRunAt`, which it checks
 * whole whenever it writes that map. A later phase's last-run time goes in `addedPhaseRunAt`
 * instead, which 0.5.26 never writes, so a host rolled back to it can still finish its own phases.
 * Frozen: never add a phase here.
 */
export const LAST_PHASE_RUN_AT_KEYS: readonly string[] = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'G2',
  'G3',
  'P',
]
