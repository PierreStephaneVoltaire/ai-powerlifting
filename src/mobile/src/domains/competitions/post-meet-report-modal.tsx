import { useMemo, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type {
  CompetitionAttempt,
  CompetitionAttemptResult,
  CompetitionMissReason,
  PostMeetReport,
  UserCompetition,
} from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { ActionButton } from './action-button'
import { ChoiceChips } from './choice-chips'
import { NumberField } from './number-field'
import { TextField } from './text-field'
import {
  ATTEMPT_RESULTS,
  GRADE_OPTIONS,
  LIFTS,
  MISS_REASONS,
  normalizeAttempt,
} from './model'
import { type DisplayUnit, toDisplayUnit } from './units'

export interface PostMeetReportModalProps {
  competition: UserCompetition
  initialBodyWeightKg: number | null
  initialReport: PostMeetReport
  readOnly?: boolean
  onClose: () => void
  onComplete: (bodyWeightKg: number, report: PostMeetReport) => Promise<void>
}

const LIFT_KEY_PREFIX = 'competitions.lift.'

const MISS_REASON_KEYS: Record<CompetitionMissReason, string> = {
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
  equipment_issue: 'competitions.reason.equipmentIssue',
}

function resultLabel(result: CompetitionAttemptResult): string {
  if (result === 'made') return t('competitions.resultMade')
  if (result === 'missed') return t('competitions.resultMissed')
  return t('competitions.resultNotTaken')
}

export function PostMeetReportModal({
  competition,
  initialBodyWeightKg,
  initialReport,
  readOnly = false,
  onClose,
  onComplete,
}: PostMeetReportModalProps) {
  const colors = useThemeColors()
  const unit: DisplayUnit = competition.units ?? 'kg'
  const [bodyWeightText, setBodyWeightText] = useState(
    initialBodyWeightKg != null ? String(toDisplayUnit(initialBodyWeightKg, unit)) : '',
  )
  const [report, setReport] = useState<PostMeetReport>(initialReport)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(false)

  const madeCount = useMemo(
    () => report.attempts.filter((attempt) => attempt.result === 'made').length,
    [report.attempts],
  )

  const updateReport = (patch: Partial<PostMeetReport>) => {
    setReport((current) => ({ ...current, ...patch }))
  }

  const updateAttempt = (index: number, patch: Partial<CompetitionAttempt>) => {
    setReport((current) => ({
      ...current,
      attempts: current.attempts.map((attempt, position) => {
        if (position !== index) return attempt
        const next = { ...attempt, ...patch }
        if (patch.result && patch.result !== 'missed') {
          next.miss_reasons = []
          next.miss_category = null
        }
        return normalizeAttempt(next, attempt.lift, attempt.attempt_number)
      }),
    }))
  }

  const toggleMissReason = (attemptIndex: number, reason: CompetitionMissReason) => {
    setReport((current) => ({
      ...current,
      attempts: current.attempts.map((attempt, position) => {
        if (position !== attemptIndex) return attempt
        const exists = attempt.miss_reasons.includes(reason)
        const miss_reasons = exists
          ? attempt.miss_reasons.filter((item) => item !== reason)
          : [...attempt.miss_reasons, reason]
        return { ...attempt, miss_reasons }
      }),
    }))
  }

  const submit = async () => {
    if (submitting) return
    setSubmitting(true)
    setError(false)
    try {
      const parsed = Number(bodyWeightText.replace(',', '.'))
      await onComplete(Number.isFinite(parsed) && parsed > 0 ? parsed : 0, report)
    } catch {
      setError(true)
    } finally {
      setSubmitting(false)
    }
  }

  const attemptResultOptions = ATTEMPT_RESULTS.map((result) => ({
    value: result,
    label: resultLabel(result),
  }))

  const bodyWeightValue = (() => {
    const parsed = Number(bodyWeightText.replace(',', '.'))
    return bodyWeightText && Number.isFinite(parsed) ? parsed : null
  })()

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.backdropPress}
          onPress={onClose}
        />
        <View style={[styles.sheet, { backgroundColor: colors.bgSurface }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {t('competitions.postMeetTitle')}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="post-meet-report-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              {t('competitions.postMeetHint')}
            </Text>

            <View style={styles.inputRow}>
              <NumberField
                label={`${t('competitions.weighIn')} (${unit})`}
                value={bodyWeightValue}
                onValueChange={(value) => setBodyWeightText(value != null ? String(value) : '')}
                disabled={readOnly}
                testID="post-meet-bodyweight"
              />
              <NumberField
                label={t('competitions.sleepHours')}
                value={report.sleep_hours}
                onValueChange={(value) => updateReport({ sleep_hours: value })}
                disabled={readOnly}
                testID="post-meet-sleep"
              />
            </View>

            <View style={styles.inputRow}>
              <NumberField
                label={t('competitions.caffeineMg')}
                value={report.caffeine_mg}
                onValueChange={(value) => updateReport({ caffeine_mg: value })}
                disabled={readOnly}
                testID="post-meet-caffeine"
              />
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('competitions.attemptCard')}
            </Text>
            {LIFTS.map((lift) => (
              <View key={lift}>
                <Text style={[styles.liftLabel, { color: colors.textPrimary }]}>
                  {t((LIFT_KEY_PREFIX + lift) as StringKey)}
                </Text>
                {[1, 2, 3].map((attemptNumber) => {
                  const index = LIFTS.indexOf(lift) * 3 + (attemptNumber - 1)
                  const attempt = report.attempts[index]
                  if (!attempt) return null
                  const key = `${attempt.lift}-${attempt.attempt_number}`
                  return (
                    <View
                      key={key}
                      testID={`post-meet-attempt-${key}`}
                      style={[styles.attemptCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                    >
                      <View style={styles.attemptRow}>
                        <Text style={[styles.attemptTitle, { color: colors.textPrimary }, tabularNums]}>
                          {`${t((LIFT_KEY_PREFIX + attempt.lift) as StringKey)} ${attempt.attempt_number}`}
                        </Text>
                        <View style={styles.attemptWeight}>
                          <NumberField
                            label={unit}
                            value={attempt.kg != null ? toDisplayUnit(attempt.kg, unit) : null}
                            onValueChange={(value) => updateAttempt(index, { kg: value })}
                            disabled={readOnly}
                            testID={`post-meet-attempt-${key}-kg`} placeholder="0"
                          />
                        </View>
                      </View>
                      <ChoiceChips
                        options={attemptResultOptions}
                        value={attempt.result}
                        onSelect={(result) => updateAttempt(index, { result })}
                        disabled={readOnly}
                        testID={`post-meet-attempt-${key}-result`}
                      />
                      {attempt.result === 'missed' ? (
                        <View style={styles.missBlock}>
                          <Text style={[styles.missLabel, { color: colors.textMuted }]}>
                            {t('competitions.missReasons')}
                          </Text>
                          <View style={styles.missChips}>
                            {MISS_REASONS.map((reason) => {
                              const active = attempt.miss_reasons.includes(reason)
                              return (
                                <Pressable
                                  key={reason}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: active }}
                                  disabled={readOnly}
                                  onPress={() => toggleMissReason(index, reason)}
                                  testID={`post-meet-miss-${key}-${reason}`}
                                  style={({ pressed }) => [
                                    styles.missChip,
                                    {
                                      backgroundColor: active ? colors.statusFailedDim : colors.bgSurface,
                                      borderColor: active ? colors.destructive : colors.borderSubtle,
                                      opacity: readOnly ? 0.5 : pressed ? 0.85 : 1,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.missChipText,
                                      { color: active ? colors.destructive : colors.textSecondary },
                                    ]}
                                  >
                                    {t(MISS_REASON_KEYS[reason] as StringKey)}
                                  </Text>
                                </Pressable>
                              )
                            })}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  )
                })}
              </View>
            ))}

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('competitions.attemptGrade')}
            </Text>
            <ChoiceChips
              options={GRADE_OPTIONS.map((grade) => ({ value: String(grade), label: String(grade) }))}
              value={report.attempt_selection_grade != null ? String(report.attempt_selection_grade) : null}
              onSelect={(value) => updateReport({ attempt_selection_grade: Number(value) as PostMeetReport['attempt_selection_grade'] })}
              disabled={readOnly}
              testID="post-meet-grade"
            />

            <TextField
              label={t('competitions.warmupTiming')}
              value={report.warmup_timing}
              onValueChange={(value) => updateReport({ warmup_timing: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-warmup"
            />
            <TextField
              label={t('competitions.travelNotes')}
              value={report.travel_notes}
              onValueChange={(value) => updateReport({ travel_notes: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-travel"
            />
            <TextField
              label={t('competitions.foodBefore')}
              value={report.pre_meet_food}
              onValueChange={(value) => updateReport({ pre_meet_food: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-food-before"
            />
            <TextField
              label={t('competitions.foodDuring')}
              value={report.during_meet_food}
              onValueChange={(value) => updateReport({ during_meet_food: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-food-during"
            />
            <TextField
              label={t('competitions.caffeineTiming')}
              value={report.caffeine_timing}
              onValueChange={(value) => updateReport({ caffeine_timing: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-caffeine-timing"
            />
            <TextField
              label={t('competitions.equipmentIssues')}
              value={report.equipment_issues}
              onValueChange={(value) => updateReport({ equipment_issues: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-equipment"
            />
            <TextField
              label={t('competitions.commandsMissed')}
              value={report.commands_missed}
              onValueChange={(value) => updateReport({ commands_missed: value })}
              disabled={readOnly}
              multiline
              testID="post-meet-commands"
            />
            <TextField
              label={t('competitions.meetNotes')}
              value={report.notes}
              onValueChange={(value) => updateReport({ notes: value })}
              disabled={readOnly}
              multiline
              numberOfLines={3}
              testID="post-meet-notes"
            />

            <Text style={[styles.summary, { color: colors.textSecondary }, tabularNums]}>
              {t('competitions.madeOfNine', { made: String(madeCount) })}
            </Text>

            {error ? (
              <Text style={{ color: colors.destructive, fontSize: 13 }}>{t('competitions.completeFailed')}</Text>
            ) : null}

            <View style={styles.actions}>
              <ActionButton label={t('common.cancel')} onPress={onClose} disabled={submitting} testID="post-meet-cancel" />
              <ActionButton
                label={t('competitions.completeMeet')}
                variant="primary"
                onPress={() => void submit()}
                disabled={readOnly}
                loading={submitting}
                testID="post-meet-submit"
              />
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
    maxHeight: '92%',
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
    gap: 12,
    paddingBottom: 34,
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  liftLabel: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  attemptCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
    marginBottom: 8,
  },
  attemptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  attemptTitle: {
    fontSize: 13,
    fontWeight: '700',
    minWidth: 70,
  },
  attemptWeight: {
    flex: 1,
    minWidth: 110,
  },
  missBlock: {
    gap: 6,
  },
  missLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  missChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  missChip: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  missChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  summary: {
    fontSize: 13,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
})
