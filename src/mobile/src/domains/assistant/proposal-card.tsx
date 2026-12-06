import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { AppIcon } from '@/ui/app-icon'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { approveProposal, rejectProposal, type AssistantProposal } from './api'

export interface AssistantProposalCardProps {
  proposal: AssistantProposal
  readOnly?: boolean
  onChange: (next: AssistantProposal) => void
  onError?: (message: string) => void
  testID?: string
}

function formatDiff(diff: unknown): string {
  if (typeof diff === 'string') return diff
  try {
    return JSON.stringify(diff, null, 2)
  } catch {
    return String(diff)
  }
}

function stateLabel(state: string): string {
  if (state === 'committed' || state === 'applied' || state === 'approved') return t('assistant.state.applied')
  if (state === 'rejected') return t('assistant.state.rejected')
  if (state === 'failed' || state === 'stale') return t('assistant.state.failed')
  if (state === 'pending') return t('assistant.state.pending')
  if (state === 'cancelled') return t('assistant.state.cancelled')
  if (state === 'expired') return t('assistant.state.expired')
  return state
}

function stateColor(state: string, colors: ReturnType<typeof useThemeColors>): string {
  if (state === 'committed' || state === 'applied' || state === 'approved') return colors.statusCompleted
  if (state === 'failed' || state === 'stale') return colors.destructive
  if (state === 'pending') return colors.statusSkipped
  return colors.textMuted
}

export function AssistantProposalCard({ proposal, readOnly = false, onChange, onError, testID = 'assistant-proposal' }: AssistantProposalCardProps) {
  const colors = useThemeColors()
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = proposal.state === 'pending'
  const failed = proposal.state === 'failed' || proposal.state === 'stale'

  const decide = async (approve: boolean) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const next = approve
        ? await approveProposal(proposal.id, proposal.destructive ? proposal.target_id : undefined)
        : await rejectProposal(proposal.id)
      onChange(next)
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : t('assistant.decideFailed')
      setError(message)
      onError?.(message)
    } finally {
      setBusy(false)
    }
  }

  const approveDisabled = busy || readOnly || (proposal.destructive && !confirmed)

  return (
    <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]} testID={testID}>
      <View style={styles.header}>
        <Text style={[styles.summary, { color: colors.textPrimary }]} numberOfLines={2}>
          {proposal.summary || proposal.operation}
        </Text>
        <View style={styles.badges}>
          {proposal.destructive ? (
            <View style={[styles.badge, { backgroundColor: colors.statusFailedDim }]}>
              <Text style={{ color: colors.destructive, fontSize: 11, fontWeight: '700' }}>{t('assistant.destructiveBadge')}</Text>
            </View>
          ) : null}
          <View style={[styles.badge, { backgroundColor: colors.bgElevated }]}>
            <Text style={{ color: stateColor(proposal.state, colors), fontSize: 11, fontWeight: '700' }}>{stateLabel(proposal.state)}</Text>
          </View>
        </View>
      </View>
      <View style={[styles.diffBox, { backgroundColor: colors.bgElevated }]}>
        <Text style={[styles.diff, { color: colors.textSecondary }, tabularNums]} numberOfLines={8}>
          {formatDiff(proposal.diff)}
        </Text>
      </View>
      {pending && proposal.destructive ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: confirmed }}
          testID={`${testID}-confirm`}
          disabled={busy || readOnly}
          onPress={() => setConfirmed(value => !value)}
          style={styles.confirmRow}
        >
          <View style={[
            styles.checkbox,
            {
              borderColor: confirmed ? colors.accent : colors.borderSubtle,
              backgroundColor: confirmed ? colors.accent : 'transparent',
            },
          ]}>
            {confirmed ? <AppIcon ios="checkmark" android="check" size={11} color={colors.onAccent} /> : null}
          </View>
          <Text style={[styles.confirmLabel, { color: colors.textSecondary }]}>
            {t('assistant.destructiveConfirm', { target: proposal.target_id })}
          </Text>
        </Pressable>
      ) : null}
      {failed ? (
        <View style={styles.failure}>
          <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>{t('assistant.writeFailed')}</Text>
          {proposal.commit_error ? (
            <Text style={[styles.commitError, { color: colors.destructive }]}>{proposal.commit_error}</Text>
          ) : null}
        </View>
      ) : null}
      {error ? <Text style={{ color: colors.destructive, fontSize: 12 }}>{error}</Text> : null}
      {pending ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            testID={`${testID}-approve`}
            disabled={approveDisabled}
            onPress={() => { void decide(true) }}
            style={({ pressed }) => [
              styles.actionButton,
              { backgroundColor: proposal.destructive ? colors.destructive : colors.accent, opacity: approveDisabled ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: '700' }}>{t('assistant.approve')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            testID={`${testID}-reject`}
            disabled={busy || readOnly}
            onPress={() => { void decide(false) }}
            style={({ pressed }) => [
              styles.actionButton,
              { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, opacity: busy || readOnly ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }}>{t('assistant.reject')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  summary: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  badges: {
    flexDirection: 'row',
    gap: 6,
  },
  badge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  diffBox: {
    borderRadius: 10,
    padding: 10,
    maxHeight: 160,
  },
  diff: {
    fontSize: 12,
    lineHeight: 17,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabel: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  failure: {
    gap: 2,
  },
  commitError: {
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
  },
})
