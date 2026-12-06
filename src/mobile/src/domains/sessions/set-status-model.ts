import type { FailedSetReason, SetStatus } from '@powerlifting/types'
import type { StringKey } from '@/i18n/strings'

export const SET_STATUS_ORDER: SetStatus[] = ['pending', 'completed', 'failed', 'skipped']

export const SET_STATUS_LABEL_KEYS: Record<SetStatus, StringKey> = {
  pending: 'sessions.setStatus.pending',
  completed: 'sessions.setStatus.completed',
  failed: 'sessions.setStatus.failed',
  skipped: 'sessions.setStatus.skipped',
}

export const FAILED_SET_REASON_VALUES: FailedSetReason[] = [
  'strength_failure',
  'technical_failure',
  'command_failure',
  'grip',
  'depth',
  'pause',
  'lockout',
  'balance',
  'pain',
  'fatigue',
  'misload_bad_attempt_selection',
]

export const FAILED_SET_REASON_LABEL_KEYS: Record<FailedSetReason, StringKey> = {
  strength_failure: 'sessions.reason.strengthFailure',
  technical_failure: 'sessions.reason.technicalFailure',
  command_failure: 'sessions.reason.commandFailure',
  grip: 'sessions.reason.grip',
  depth: 'sessions.reason.depth',
  pause: 'sessions.reason.pause',
  lockout: 'sessions.reason.lockout',
  balance: 'sessions.reason.balance',
  pain: 'sessions.reason.pain',
  fatigue: 'sessions.reason.fatigue',
  misload_bad_attempt_selection: 'sessions.reason.misload',
}

export function uniqueFailedSetReasons(reasons: readonly FailedSetReason[]): FailedSetReason[] {
  const unique: FailedSetReason[] = []
  for (const reason of reasons) {
    if (!unique.includes(reason)) unique.push(reason)
  }
  return unique
}

export function nextSetStatus(status: SetStatus): SetStatus {
  const index = SET_STATUS_ORDER.indexOf(status)
  return SET_STATUS_ORDER[(index + 1) % SET_STATUS_ORDER.length]
}

export function displaySetStatus(status: SetStatus, sessionCompleted: boolean): SetStatus {
  return sessionCompleted && status === 'pending' ? 'completed' : status
}

export function failedSetReasonSummary(reasons: readonly FailedSetReason[], labelFor: (reason: FailedSetReason) => string): string {
  return reasons.map(labelFor).join(' · ')
}