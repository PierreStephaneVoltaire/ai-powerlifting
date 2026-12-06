import type { Phase } from '@powerlifting/types'

const DEFAULT_BLOCK = 'current'

const PHASE_PALETTE = [
  '#94a3b8',
  '#3b82f6',
  '#f97316',
  '#ef4444',
  '#14b8a6',
  '#a855f7',
  '#22c55e',
  '#eab308',
]

function phaseBlock(phase: Phase): string {
  return phase.block ?? DEFAULT_BLOCK
}

export function phaseColor(phase: Phase, allPhases: Phase[]): string {
  const block = phaseBlock(phase)
  const blockPhases = allPhases.filter(candidate => phaseBlock(candidate) === block)
  const index = blockPhases.findIndex(candidate => candidate.name === phase.name)
  return PHASE_PALETTE[index >= 0 ? index % PHASE_PALETTE.length : 0]
}
