import type { Exercise, Session } from '@powerlifting/types'
import { useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { requestAutoRegulation, type AutoRegulationConversationEntry, type AutoRegulationMode, type AutoRegulationResponse } from './api'

const AUTO_REGULATION_MODES: { value: AutoRegulationMode; labelKey: StringKey }[] = [
  { value: 'change_weight', labelKey: 'sessions.autoRegulationModeWeight' },
  { value: 'change_exercise', labelKey: 'sessions.autoRegulationModeExercise' },
]

const AUTO_REGULATION_TOGGLES: { key: string; labelKey: StringKey }[] = [
  { key: 'equipment_unavailable', labelKey: 'sessions.autoRegulationToggleEquipment' },
  { key: 'limited_time', labelKey: 'sessions.autoRegulationToggleTime' },
  { key: 'fatigue', labelKey: 'sessions.autoRegulationToggleFatigue' },
  { key: 'pain_or_injury', labelKey: 'sessions.autoRegulationTogglePain' },
  { key: 'too_easy', labelKey: 'sessions.autoRegulationToggleTooEasy' },
  { key: 'too_hard', labelKey: 'sessions.autoRegulationToggleTooHard' },
  { key: 'technique_breakdown', labelKey: 'sessions.autoRegulationToggleTechnique' },
]

interface ChangeRow {
  label: string
  before: string
  after: string
  delta: string | null
}

function formatQuantity(value: number | null | undefined): string {
  return value == null ? '--' : String(value)
}

function numericDelta(before: number | null | undefined, after: number | null | undefined): string | null {
  if (before == null && after == null) return null
  const left = before ?? 0
  const right = after ?? 0
  if (left === right) return null
  const diff = Number((right - left).toFixed(1))
  if (diff === 0) return null
  return `${diff > 0 ? '+' : ''}${diff}`
}

function buildChangeRows(current: Exercise, proposed: Exercise): ChangeRow[] {
  const rows: ChangeRow[] = []
  if (current.name !== proposed.name) {
    rows.push({ label: t('publicProfile.exercise'), before: current.name, after: proposed.name, delta: null })
  }
  const setsDelta = numericDelta(current.sets, proposed.sets)
  if (setsDelta) {
    rows.push({ label: t('sessions.setLabel'), before: formatQuantity(current.sets), after: formatQuantity(proposed.sets), delta: setsDelta })
  }
  const repsDelta = numericDelta(current.reps, proposed.reps)
  if (repsDelta) {
    rows.push({ label: t('sessions.repsLabel'), before: formatQuantity(current.reps), after: formatQuantity(proposed.reps), delta: repsDelta })
  }
  const kgDelta = numericDelta(current.kg, proposed.kg)
  if (kgDelta) {
    rows.push({ label: t('sessions.weightLabel'), before: formatQuantity(current.kg), after: formatQuantity(proposed.kg), delta: kgDelta })
  }
  const rpeDelta = numericDelta(current.rpe, proposed.rpe)
  if (rpeDelta) {
    rows.push({ label: t('sessions.rpeLabel'), before: formatQuantity(current.rpe), after: formatQuantity(proposed.rpe), delta: rpeDelta })
  }
  return rows
}

export interface AutoRegulationViewProps {
  session: Session
  sessionIndex: number
  exerciseIndex: number
  onClose: () => void
  onApply: (proposedExercises: Exercise[], reasoningNote: string) => void
}

export function AutoRegulationView({ session, sessionIndex, exerciseIndex, onClose, onApply }: AutoRegulationViewProps) {
  const colors = useThemeColors()
  const exercise = session.exercises[exerciseIndex]
  const [mode, setMode] = useState<AutoRegulationMode>('change_weight')
  const [toggles, setToggles] = useState<Record<string, boolean>>({})
  const [message, setMessage] = useState('')
  const [conversation, setConversation] = useState<AutoRegulationConversationEntry[]>([])
  const [response, setResponse] = useState<AutoRegulationResponse | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const proposed = response?.status === 'ready' ? response.proposed_exercises?.[exerciseIndex] ?? null : null
  const changeRows = proposed && exercise ? buildChangeRows(exercise, proposed) : []
  const regulationUnavailable = response?.status === 'ready' && (!proposed || (changeRows.length === 0 && (response?.diff.length ?? 0) === 0))
  const canApply = Boolean(proposed) && (changeRows.length > 0 || (response?.diff.length ?? 0) > 0)

  const toggleConstraint = (key: string) => {
    setToggles(previous => ({ ...previous, [key]: !previous[key] }))
  }

  const send = async () => {
    if (sending || !exercise) return
    setSending(true)
    setError(null)
    const trimmed = message.trim()
    const nextConversation = trimmed
      ? [...conversation, { role: 'user' as const, content: trimmed }]
      : conversation
    try {
      const result = await requestAutoRegulation(session.date, sessionIndex, {
        session,
        exerciseIndex,
        mode,
        toggles,
        userMessage: trimmed,
        conversation,
      })
      setConversation([...nextConversation, { role: 'assistant' as const, content: result.message }])
      setResponse(result)
      setMessage('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  const apply = () => {
    if (!canApply || !response?.proposed_exercises) return
    onApply(response.proposed_exercises, response.reasoning_note || response.reasoning)
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.backdropPress}
          onPress={onClose}
        />
        <View testID="auto-regulation-sheet" style={[styles.sheet, { backgroundColor: colors.bgSurface }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {`${exercise?.name ?? ''} · ${t('sessions.autoRegulation')}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="auto-regulation-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {error ? (
              <View testID="auto-regulation-error" style={[styles.errorCard, { borderColor: colors.destructive }]}>
                <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
              </View>
            ) : null}

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulation')}</Text>
            <View style={styles.modeRow}>
              {AUTO_REGULATION_MODES.map(option => {
                const selected = mode === option.value
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    testID={`auto-regulation-mode-${option.value}`}
                    onPress={() => { setMode(option.value) }}
                    style={({ pressed }) => [
                      styles.modeChip,
                      {
                        backgroundColor: selected ? colors.accent : colors.bgElevated,
                        borderColor: colors.borderSubtle,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: selected ? colors.onAccent : colors.textPrimary, fontSize: 13, fontWeight: '700' }}>
                      {t(option.labelKey)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulationConstraints')}</Text>
            <View style={styles.toggleWrap}>
              {AUTO_REGULATION_TOGGLES.map(toggle => {
                const selected = Boolean(toggles[toggle.key])
                return (
                  <Pressable
                    key={toggle.key}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    testID={`auto-regulation-toggle-${toggle.key}`}
                    onPress={() => { toggleConstraint(toggle.key) }}
                    style={({ pressed }) => [
                      styles.toggleChip,
                      {
                        backgroundColor: selected ? colors.accentBlueDim : colors.bgElevated,
                        borderColor: selected ? colors.accent : colors.borderSubtle,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: selected ? colors.accent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      {t(toggle.labelKey)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            {conversation.length > 0 ? (
              <View testID="auto-regulation-conversation" style={styles.conversationBlock}>
                {conversation.map((entry, index) => (
                  <View
                    key={`${entry.role}-${index}`}
                    style={[
                      styles.conversationCard,
                      {
                        backgroundColor: entry.role === 'assistant' ? colors.accentBlueDim : colors.bgElevated,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  >
                    <Text style={{ color: colors.textPrimary, fontSize: 13, lineHeight: 18 }}>{entry.content}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {response?.status === 'needs_more_info' && response.follow_up_questions.length > 0 ? (
              <View testID="auto-regulation-follow-ups" style={[styles.infoCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulationFollowUps')}</Text>
                {response.follow_up_questions.map((question, index) => (
                  <Text key={`${index}-${question}`} style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18 }}>
                    {question}
                  </Text>
                ))}
              </View>
            ) : null}

            {response?.status === 'denied' ? (
              <View testID="auto-regulation-denied" style={[styles.infoCard, { borderColor: colors.destructive, backgroundColor: colors.bgElevated }]}>
                <Text style={{ color: colors.destructive, fontSize: 13, lineHeight: 18 }}>{response.message}</Text>
              </View>
            ) : null}

            {response?.status === 'ready' && response.diff.length > 0 ? (
              <View testID="auto-regulation-diffs" style={[styles.infoCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulationDiffs')}</Text>
                {response.diff.map((line, index) => (
                  <Text key={`${index}-${line}`} style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18 }}>
                    {line}
                  </Text>
                ))}
              </View>
            ) : null}

            {proposed && changeRows.length > 0 ? (
              <View testID="auto-regulation-proposed" style={[styles.infoCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulationProposed')}</Text>
                <View style={styles.changeHeaderRow}>
                  <Text style={[styles.changeHeader, { color: colors.textMuted }]} />
                  <Text style={[styles.changeHeader, { color: colors.textMuted }]}>{t('sessions.autoRegulationCurrent')}</Text>
                  <Text style={[styles.changeHeader, { color: colors.textMuted }]}>{t('sessions.autoRegulationProposedTarget')}</Text>
                </View>
                {changeRows.map(row => (
                  <View key={row.label} style={styles.changeRow}>
                    <Text style={[styles.changeLabel, { color: colors.textSecondary }]} numberOfLines={1}>{row.label}</Text>
                    <Text style={[styles.changeValue, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>{row.before}</Text>
                    <Text style={[styles.changeValue, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
                      {row.delta ? `${row.after} (${row.delta})` : row.after}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {regulationUnavailable ? (
              <Text testID="auto-regulation-empty" style={{ color: colors.textSecondary, fontSize: 14 }}>
                {t('sessions.autoRegulationEmpty')}
              </Text>
            ) : null}

            {response?.status === 'ready' && (response.reasoning || response.reasoning_note) ? (
              <View testID="auto-regulation-reasoning" style={[styles.infoCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulationReasoning')}</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18 }}>
                  {response.reasoning_note || response.reasoning}
                </Text>
              </View>
            ) : null}

            <View style={styles.contextBlock}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.autoRegulationContext')}</Text>
              <TextInput
                value={message}
                onChangeText={setMessage}
                multiline
                placeholder={t('sessions.autoRegulationContextPlaceholder')}
                placeholderTextColor={colors.textMuted}
                editable={!sending}
                testID="auto-regulation-context"
                style={[styles.contextInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
              />
            </View>

            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                testID="auto-regulation-send"
                disabled={sending || !exercise}
                onPress={() => { void send() }}
                style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.accent, opacity: sending || !exercise ? 0.5 : pressed ? 0.85 : 1 }]}
              >
                {sending ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('common.send')}</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="auto-regulation-apply"
                disabled={!canApply}
                onPress={apply}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  {
                    borderColor: colors.borderSubtle,
                    backgroundColor: colors.bgElevated,
                    opacity: canApply ? (pressed ? 0.85 : 1) : 0.5,
                  },
                ]}
              >
                <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('sessions.autoRegulationApply')}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  backdropPress: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 14,
    maxHeight: '85%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  closeButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  sheetBody: {
    padding: 16,
    paddingTop: 4,
    gap: 10,
    paddingBottom: 34,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  errorCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  infoCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 6,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  toggleWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleChip: {
    minHeight: 34,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  conversationBlock: {
    gap: 8,
  },
  conversationCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  changeHeaderRow: {
    flexDirection: 'row',
    gap: 8,
  },
  changeHeader: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  changeLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  changeValue: {
    flex: 1,
    fontSize: 13,
    textAlign: 'center',
  },
  contextBlock: {
    gap: 6,
  },
  contextInput: {
    minHeight: 76,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
})
