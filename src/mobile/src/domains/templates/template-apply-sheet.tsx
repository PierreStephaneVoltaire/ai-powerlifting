import type { ApplyTemplatePreview, ApplyTemplateTarget } from './templates-api'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import * as Crypto from 'expo-crypto'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { applyTemplate, confirmApplyTemplate } from './templates-api'
import { ActionButton, Badge, Banner, CoachCueBanner, NumericField, SectionHeading, cardStyle } from './templates-ui'
import {
  WEEK_START_DAYS,
  appliedExerciseSummary,
  coachNoteText,
  isValidIsoDate,
  summarizeAppliedPreviewSessions,
  type AppliedPreviewSession,
} from './templates-model'

const TARGETS: readonly ApplyTemplateTarget[] = ['new_block', 'append', 'replace_incomplete']

function targetLabel(target: ApplyTemplateTarget): string {
  switch (target) {
    case 'append':
      return t('templates.strategyAppend')
    case 'replace_incomplete':
      return t('templates.strategyReplace')
    default:
      return t('templates.strategyNewBlock')
  }
}

function AppliedSessionPreviewItem({ session, index }: { session: AppliedPreviewSession; index: number }) {
  const colors = useThemeColors()
  const unresolvedLabel = t('templates.previewUnresolvedLoad')
  const dayAlts = session.alternatives ?? []
  return (
    <View
      style={[styles.previewSessionCard, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}
      testID={`template-apply-preview-session-${index}`}
    >
      <View style={styles.previewSessionHeader}>
        <Text style={[styles.previewSessionTitle, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {`${session.date} · ${session.day}${session.week ? ` · ${session.week}` : ''}`}
        </Text>
        {dayAlts.length > 0 ? (
          <Badge
            label={
              dayAlts.length === 1
                ? t('templates.dayAlternativeBadge', { count: 1 })
                : t('templates.dayAlternativesBadge', { count: dayAlts.length })
            }
            tone="warning"
          />
        ) : null}
      </View>
      <CoachCueBanner note={session.coach_notes} compact />
      {(session.planned_exercises ?? []).map((exercise, exIndex) => (
        <View key={`${session.date}-${exIndex}`} style={styles.previewExercise}>
          <Text style={[styles.previewExerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
            {`${exercise.name} · ${appliedExerciseSummary(exercise, unresolvedLabel)}`}
          </Text>
          {coachNoteText(exercise.coach_notes) ? (
            <Text style={[styles.previewCueInline, { color: colors.accent }]} numberOfLines={1}>
              {`${t('templates.coachCueBadge')}: ${coachNoteText(exercise.coach_notes)}`}
            </Text>
          ) : null}
          {(exercise.alternatives ?? []).map((sub, subIndex) => (
            <Text
              key={`${session.date}-${exIndex}-sub-${subIndex}`}
              style={[styles.previewSubLine, { color: colors.textSecondary }, tabularNums]}
              numberOfLines={1}
            >
              {`↳ ${sub.name} · ${appliedExerciseSummary(sub, unresolvedLabel)}`}
            </Text>
          ))}
        </View>
      ))}
      {dayAlts.map((alt, altIndex) => (
        <View
          key={alt.id || `${session.date}-alt-${altIndex}`}
          style={[styles.previewDayAlt, { borderLeftColor: colors.statusSkipped }]}
        >
          <Text style={[styles.previewDayAltTitle, { color: colors.statusSkipped }]} numberOfLines={1}>
            {alt.label}
          </Text>
          {coachNoteText(alt.coach_notes) ? (
            <Text style={[styles.previewCueInline, { color: colors.accent }]} numberOfLines={1}>
              {coachNoteText(alt.coach_notes)}
            </Text>
          ) : null}
          {(alt.planned_exercises ?? []).slice(0, 3).map((exercise, exIndex) => (
            <Text
              key={`${alt.id}-${exIndex}`}
              style={[styles.previewSubLine, { color: colors.textSecondary }, tabularNums]}
              numberOfLines={1}
            >
              {`${exercise.name} · ${appliedExerciseSummary(exercise, unresolvedLabel)}`}
            </Text>
          ))}
        </View>
      ))}
    </View>
  )
}

export function ApplyTemplateSheet({
  open,
  sk,
  onClose,
  onApplied,
}: {
  open: boolean
  sk: string
  onClose: () => void
  onApplied: () => void
}) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [target, setTarget] = useState<ApplyTemplateTarget>('new_block')
  const [startDate, setStartDate] = useState('')
  const [weekStartDay, setWeekStartDay] = useState<string>('Monday')
  const [preview, setPreview] = useState<ApplyTemplatePreview | null>(null)
  const [backfills, setBackfills] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dateError, setDateError] = useState(false)

  const missingMaxes = preview?.status === 'gate_blocked' ? preview.missing_maxes ?? preview.missing_exercises ?? [] : []
  const needsMaxes = missingMaxes.length > 0
  const maxesComplete = needsMaxes && missingMaxes.every(name => Number(backfills[name]) > 0)
  const previewSessions = preview?.preview_sessions ?? []
  const previewCounts = summarizeAppliedPreviewSessions(previewSessions)

  const reset = () => {
    setTarget('new_block')
    setStartDate('')
    setWeekStartDay('Monday')
    setPreview(null)
    setBackfills({})
    setError(null)
    setDateError(false)
  }

  const close = () => {
    if (busy) return
    reset()
    onClose()
  }

  const runPreview = async () => {
    if (busy) return
    if (startDate.trim() && !isValidIsoDate(startDate.trim())) {
      setDateError(true)
      return
    }
    setDateError(false)
    setBusy(true)
    setError(null)
    try {
      const result = await applyTemplate(sk, {
        target,
        ...(startDate.trim() ? { start_date: startDate.trim() } : {}),
        week_start_day: weekStartDay as (typeof WEEK_START_DAYS)[number],
      })
      setPreview(result)
      if (result.status === 'gate_blocked') {
        setBackfills({})
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('templates.applyFailed'))
    } finally {
      setBusy(false)
    }
  }

  const runConfirm = async () => {
    if (busy || !preview) return
    if (needsMaxes && !maxesComplete) return
    setBusy(true)
    setError(null)
    try {
      const backfilled_maxes: Record<string, number> = {}
      for (const name of missingMaxes) {
        const value = Number(backfills[name])
        if (Number.isFinite(value) && value > 0) backfilled_maxes[name] = value
      }
      await confirmApplyTemplate(sk, {
        ...(needsMaxes ? { backfilled_maxes } : {}),
        ...(preview.start_date ? { start_date: preview.start_date } : {}),
        week_start_day: (preview.week_start_day ?? weekStartDay) as (typeof WEEK_START_DAYS)[number],
        target: preview.target ?? target,
        ...(preview.block_id ? { block_id: preview.block_id } : {}),
        ...(preview.block_name ? { block_name: preview.block_name } : {}),
        operation_id: Crypto.randomUUID(),
      })
      reset()
      onApplied()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('templates.applyFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet index={open ? 0 : -1} snapPoints={['90%']} onClose={close}>
      <View testID="template-apply-sheet">
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
          <SectionHeading title={t('templates.applyTitle')} testID="template-apply-heading" />
          {error ? <Banner message={error} testID="template-apply-error" /> : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('templates.applyWhere')}</Text>
            <SegmentedControl
              testID="template-apply-target"
              values={TARGETS.map(option => targetLabel(option))}
              selectedIndex={Math.max(0, TARGETS.indexOf(target))}
              tintColor={colors.accent}
              appearance={colorScheme === 'dark' ? 'dark' : 'light'}
              onChange={event => {
                const option = TARGETS[event.nativeEvent.selectedSegmentIndex]
                if (option) setTarget(option)
              }}
            />
          </View>

          <NumericField
            label={t('templates.startDateLabel')}
            value={startDate}
            onChange={value => setStartDate(value.replace(/[^\d-]/g, '').slice(0, 10))}
            testID="template-apply-start-date"
            placeholder={t('templates.startDatePlaceholder')}
            disabled={busy || preview != null}
          />
          {dateError ? <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{t('templates.invalidDate')}</Text> : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('templates.weekStartDayLabel')}</Text>
            <View style={styles.chipRow}>
              {WEEK_START_DAYS.map(day => {
                const active = weekStartDay === day
                return (
                  <Pressable
                    key={day}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`template-apply-weekday-${day}`}
                    onPress={() => setWeekStartDay(day)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accent : colors.bgElevated,
                        borderColor: colors.borderSubtle,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? colors.onAccent : colors.textSecondary,
                        fontSize: 13,
                        fontWeight: '600',
                      }}
                    >
                      {day.slice(0, 3)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>

          {preview && !needsMaxes ? (
            <View style={[cardStyle(colors), styles.previewCard]} testID="template-apply-preview">
              <SectionHeading title={t('templates.applyPreviewTitle')} />
              <Badge label={targetLabel(preview.target ?? target)} tone="accent" testID="template-apply-preview-target" />
              {preview.start_date ? (
                <Text style={[styles.previewMeta, { color: colors.textSecondary }, tabularNums]}>
                  {t('templates.previewStart', { date: preview.start_date })}
                </Text>
              ) : null}
              <Text style={[styles.previewMeta, { color: colors.textSecondary }, tabularNums]}>
                {t('templates.previewWeekStart', { day: preview.week_start_day ?? weekStartDay })}
              </Text>
              {preview.block_name ? (
                <Text style={[styles.previewMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                  {t('templates.previewBlock', { name: preview.block_name })}
                </Text>
              ) : null}
              {previewSessions.length > 0 ? (
                <View style={styles.previewSessionsList}>
                  <Text style={[styles.previewSessionsHeading, { color: colors.textPrimary }, tabularNums]}>
                    {t('templates.previewSessionsHeading', { count: previewSessions.length })}
                  </Text>
                  {previewCounts.cues > 0 || previewCounts.substitutions > 0 || previewCounts.dayAlternatives > 0 ? (
                    <Text style={[styles.previewMeta, { color: colors.accent }, tabularNums]}>
                      {t('templates.previewPlanSummary', {
                        cues: previewCounts.cues,
                        subs: previewCounts.substitutions,
                        days: previewCounts.dayAlternatives,
                      })}
                    </Text>
                  ) : null}
                  {previewSessions.slice(0, 3).map((session, index) => (
                    <AppliedSessionPreviewItem key={`${session.date}-${index}`} session={session} index={index} />
                  ))}
                  {previewSessions.length > 3 ? (
                    <Text style={[styles.previewMeta, { color: colors.textMuted }]}>
                      {t('templates.previewMoreSessions', { count: previewSessions.length - 3 })}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {needsMaxes ? (
            <View style={[cardStyle(colors), styles.previewCard]} testID="template-apply-missing-maxes">
              <SectionHeading title={t('templates.missingMaxesTitle')} />
              <Text style={[styles.previewMeta, { color: colors.textSecondary }]}>
                {t('templates.missingMaxesBody')}
              </Text>
              <Text style={[styles.previewMeta, { color: colors.textMuted }]}>
                {t('templates.previewOptionalNote')}
              </Text>
              {missingMaxes.map(name => (
                <NumericField
                  key={name}
                  label={name}
                  value={backfills[name] ?? ''}
                  onChange={value =>
                    setBackfills(current => ({ ...current, [name]: value.replace(/[^\d.]/g, '') }))
                  }
                  testID={`template-apply-max-${name}`}
                  placeholder={t('templates.maxPlaceholder')}
                  disabled={busy}
                />
              ))}
            </View>
          ) : null}

          <View style={styles.actions}>
            {preview == null ? (
              <ActionButton
                label={t('templates.previewApply')}
                testID="template-apply-preview-button"
                prominent
                busy={busy}
                disabled={busy}
                onPress={() => {
                  void runPreview()
                }}
              />
            ) : needsMaxes ? (
              <ActionButton
                label={t('templates.confirmAndApply')}
                testID="template-apply-confirm"
                prominent
                busy={busy}
                disabled={busy || !maxesComplete}
                onPress={() => {
                  void runConfirm()
                }}
              />
            ) : (
              <ActionButton
                label={t('templates.applyButton')}
                testID="template-apply-confirm"
                prominent
                busy={busy}
                disabled={busy}
                onPress={() => {
                  void runConfirm()
                }}
              />
            )}
            <ActionButton label={t('common.cancel')} testID="template-apply-cancel" onPress={close} disabled={busy} />
          </View>
        </ScrollView>
      </View>
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  sheetBody: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 14,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    gap: 8,
  },
  previewMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  previewSessionsList: {
    gap: 8,
    marginTop: 4,
  },
  previewSessionsHeading: {
    fontSize: 14,
    fontWeight: '700',
  },
  previewSessionCard: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 6,
  },
  previewSessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewSessionTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  previewExercise: {
    gap: 2,
  },
  previewExerciseName: {
    fontSize: 13,
    fontWeight: '600',
  },
  previewCueInline: {
    fontSize: 12,
    lineHeight: 16,
  },
  previewSubLine: {
    fontSize: 12,
    lineHeight: 16,
    paddingLeft: 8,
  },
  previewDayAlt: {
    borderLeftWidth: 2,
    paddingLeft: 8,
    gap: 2,
  },
  previewDayAltTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  actions: {
    gap: 8,
  },
})
