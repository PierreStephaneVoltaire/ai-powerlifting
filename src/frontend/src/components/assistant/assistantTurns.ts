import { isTerminal, type AssistantHistoryTurn } from '@/api/assistant'

export function orderHistoryTurns(turns: AssistantHistoryTurn[]): AssistantHistoryTurn[] {
  return [...turns]
    .map((turn, index) => ({ turn, index, ts: Date.parse(turn.created_at) }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts)
      const bValid = Number.isFinite(b.ts)
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts
      return a.index - b.index
    })
    .map((entry) => entry.turn)
}

export function activeJobIdForTurn(
  turn: AssistantHistoryTurn | undefined,
  conversationId?: string,
): string | undefined {
  if (!turn || conversationId || isTerminal(turn.status)) return undefined
  if (turn.job_id) return turn.job_id
  if (turn.id.startsWith('msg_')) return undefined
  return turn.id
}

export function fetchableJobId(
  turnId: string | undefined,
  activeJobId: string | undefined,
): string | undefined {
  if (!turnId || turnId === activeJobId || turnId.startsWith('msg_')) return undefined
  return turnId
}
