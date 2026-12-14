import { useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import type {
  LiftResults,
  UserCompetition,
  UserCompetitionUpdate,
} from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { ActionButton } from './action-button'
import { ChoiceChips, ToggleChip } from './choice-chips'
import { NumberField } from './number-field'
import { TextField } from './text-field'
import {
  attemptSummary,
  COMPETITION_STATUSES,
  formatDateRange,
  venueDisplay,
} from './model'
import {
  fromDisplayUnit,
  toDisplayUnit,
  type DisplayUnit,
} from './units'

function userStatusTone(status: string, colors: ReturnType<typeof useThemeColors>): { background: string | null; text: string; border: string } {
  if (status === 'confirmed') return { background: colors.accentBlueDim, text: colors.accent, border: colors.accent }
  if (status === 'completed') return { background: colors.statusCompletedDim, text: colors.statusCompleted, border: colors.statusCompleted }
  if (status === 'skipped') return { background: colors.bgElevated, text: colors.textMuted, border: colors.borderSubtle }
  return { background: null, text: colors.textSecondary, border: colors.borderSubtle }
}

const STATUS_KEY_PREFIX = 'competitions.status.'
const REGISTRATION_KEY_PREFIX = 'competitions.registration.'
const RESULTS_LABEL_KEY = 'competitions.resultsLabel'
const TARGETS_LABEL_KEY = 'competitions.targetsLabel'

const LIFTS_KEY: Record<'squat' | 'bench' | 'deadlift', StringKey> = {
  squat: 'competitions.lift.squat',
  bench: 'competitions.lift.bench',
  deadlift: 'competitions.lift.deadlift',
}

export interface CompetitionEntryCardProps {
  competition: UserCompetition
  draft: UserCompetitionUpdate | null
  readOnly?: boolean
  onDraftChange: (updates: UserCompetitionUpdate) => void
  onSave: () => void
  saving?: boolean
  onOpenReport: () => void
}


export function CompetitionEntryCard({
  competition,
  draft,
  readOnly = false,
  onDraftChange,
  onSave,
  saving = false,
  onOpenReport,
}: CompetitionEntryCardProps) {
  const colors = useThemeColors()
  const [expanded, setExpanded] = useState(false)
  const view: UserCompetition = draft ? { ...competition, ...draft } : competition
  const unit: DisplayUnit = view.units ?? 'kg'
  const isCancelled = competition.cancelled
  const isCompleted = view.user_status === 'completed'
  const resultsDisabled = isCompleted && Boolean(view.post_meet_report)
  const statusOptions = COMPETITION_STATUSES.map((status) => ({
    value: status,
    label: t((STATUS_KEY_PREFIX + status) as StringKey),
  }))
  const summary = attemptSummary(view.post_meet_report)
  const liftFields = (['squat_kg', 'bench_kg', 'deadlift_kg'] as const).map((key) => {
    const source = isCompleted ? view.results : view.targets
    return {
      key,
      label: t(LIFTS_KEY[key.replace('_kg', '') as 'squat']),
      value: source?.[key] ?? null,
    }
  })
  const totals = (['squat_kg', 'bench_kg', 'deadlift_kg'] as const).map((key) => {
    const source = isCompleted ? view.results : view.targets
    return source?.[key] ?? 0
  })
  const total = totals[0] + totals[1] + totals[2]

  const setResults = (key: 'squat_kg' | 'bench_kg' | 'deadlift_kg', value: number | null) => {
    const field = isCompleted ? 'results' : 'targets'
    const current = (isCompleted ? view.results : view.targets) ?? { squat_kg: 0, bench_kg: 0, deadlift_kg: 0, total_kg: 0 }
    const next: LiftResults = {
      squat_kg: current.squat_kg || 0,
      bench_kg: current.bench_kg || 0,
      deadlift_kg: current.deadlift_kg || 0,
      total_kg: 0,
      [key]: value ?? 0,
    }
    next.total_kg = next.squat_kg + next.bench_kg + next.deadlift_kg
    onDraftChange({ [field]: next } as UserCompetitionUpdate)
  }

  return (
    <View
      testID={`competition-entry-${competition.master_id}`}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: isCancelled ? 0.6 : 1 }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        testID={`competition-entry-toggle-${competition.master_id}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>
          {competition.name}
        </Text>
        <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]} numberOfLines={2}>
          {`${formatDateRange(competition)} · ${competition.federation_label || '—'} · ${venueDisplay(competition)}`}
        </Text>
        <View style={styles.badges}>
          <View
            style={[
              styles.badge,
              userStatusTone(view.user_status, colors).background
                ? { backgroundColor: userStatusTone(view.user_status, colors).background, borderWidth: StyleSheet.hairlineWidth }
                : { borderWidth: StyleSheet.hairlineWidth },
              { borderColor: userStatusTone(view.user_status, colors).border },
            ]}
          >
            <Text style={[styles.badgeText, { color: userStatusTone(view.user_status, colors).text }]}>
              {t((STATUS_KEY_PREFIX + view.user_status) as StringKey)}
            </Text>
          </View>
          {draft ? (
            <View style={[styles.badge, { backgroundColor: colors.statusSkippedDim }]}>
              <Text style={[styles.badgeText, { color: colors.statusSkipped }]}>
                {t('common.unsavedChanges')}
              </Text>
            </View>
          ) : null}
          {isCancelled ? (
            <View style={[styles.badge, { backgroundColor: colors.statusFailedDim }]}>
              <Text style={[styles.badgeText, { color: colors.statusFailed }]}>
                {t('competitions.cancelled')}
              </Text>
            </View>
          ) : null}
          {summary ? (
            <View style={[styles.badge, { backgroundColor: colors.statusCompletedDim }]}>
              <Text style={[styles.badgeText, { color: colors.statusCompleted }, tabularNums]}>
                {t('competitions.madeOfNine', { made: String(summary.made) })}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          <View style={styles.row}>
            <TextField
              label={t('competitions.dates')}
              value={formatDateRange(competition)}
              onValueChange={() => undefined}
              disabled
              testID={`competition-dates-${competition.master_id}`}
            />
          </View>
          <View style={styles.row}>
            <TextField
              label={t('competitions.venue')}
              value={venueDisplay(competition)}
              onValueChange={() => undefined}
              disabled
              testID={`competition-venue-${competition.master_id}`}
            />
          </View>
          <View style={styles.row}>
            <TextField
              label={t('competitions.testing')}
              value={competition.testing_status}
              onValueChange={() => undefined}
              disabled
              testID={`competition-testing-${competition.master_id}`}
            />
            <TextField
              label={t('competitions.eventType')}
              value={competition.event_type ?? '—'}
              onValueChange={() => undefined}
              disabled
              testID={`competition-event-${competition.master_id}`}
            />
          </View>

          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('competitions.registrationLabel')}
          </Text>
          <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
            {t((REGISTRATION_KEY_PREFIX + (competition.registration_status ?? 'unknown')) as StringKey)}
          </Text>
          {competition.registration_url ? (
            <ActionButton
              label={t('competitions.register')}
              onPress={() => { void Linking.openURL(competition.registration_url ?? '') }}
              testID={`competition-register-${competition.master_id}`}
            />
          ) : null}

          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('competitions.yourEntry')}
          </Text>
          <View style={styles.row}>
            <ChoiceChips
              options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
              value={unit}
              onSelect={(value) => onDraftChange({ units: value as DisplayUnit })}
              disabled={readOnly || isCancelled}
              testID={`competition-units-${competition.master_id}`}
            />
          </View>
          <ChoiceChips
            options={statusOptions}
            value={view.user_status}
            onSelect={(value) => onDraftChange({ user_status: value })}
            disabled={readOnly || isCancelled}
            testID={`competition-status-${competition.master_id}`}
          />
          <View style={styles.row}>
            <NumberField
              label={`${t('competitions.weightClass')} (${unit})`}
              value={view.weight_class_kg != null ? toDisplayUnit(view.weight_class_kg, unit) : null}
              onValueChange={(value) => onDraftChange({ weight_class_kg: value != null ? fromDisplayUnit(value, unit) : null })}
              disabled={readOnly || isCancelled}
              testID={`competition-weight-class-${competition.master_id}`}
            />
            {isCompleted ? (
              <NumberField
                label={`${t('competitions.bodyWeight')} (${unit})`}
                value={view.body_weight_kg != null ? toDisplayUnit(view.body_weight_kg, unit) : null}
                onValueChange={(value) => onDraftChange({ body_weight_kg: value != null ? fromDisplayUnit(value, unit) : null })}
                disabled={readOnly || isCancelled}
                testID={`competition-body-weight-${competition.master_id}`}
              />
            ) : null}
          </View>
          <View style={styles.row}>
            <ToggleChip
              label={t('competitions.hotelRequired')}
              checked={view.hotel_required}
              onToggle={(checked) => onDraftChange({ hotel_required: checked })}
              disabled={readOnly || isCancelled}
              testID={`competition-hotel-${competition.master_id}`}
            />
            <ToggleChip
              label={t('competitions.excludeFromCalibration')}
              checked={Boolean(view.exclude_from_calibration)}
              onToggle={(checked) => onDraftChange({ exclude_from_calibration: checked })}
              disabled={readOnly || isCancelled}
              testID={`competition-exclude-${competition.master_id}`}
            />
          </View>

          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t(isCompleted ? RESULTS_LABEL_KEY : TARGETS_LABEL_KEY)}
          </Text>
          <View style={styles.row}>
            {liftFields.map((field) => (
              <NumberField
                key={field.key}
                label={field.label}
                value={field.value != null ? toDisplayUnit(field.value, unit) : null}
                onValueChange={(value) => setResults(field.key, value != null ? fromDisplayUnit(value, unit) : null)}
                disabled={readOnly || isCancelled || resultsDisabled}
                testID={`competition-${field.key}-${competition.master_id}`}
              />
            ))}
          </View>
          <View style={[styles.totalRow, { borderColor: colors.borderSubtle }]}>
            <Text style={[styles.totalLabel, { color: colors.textMuted }]}>
              {t('competitions.total')}
            </Text>
            <Text style={[styles.totalValue, { color: colors.textPrimary }, tabularNums]}>
              {`${toDisplayUnit(total, unit)} ${unit}`}
            </Text>
          </View>

          <TextField
            label={t('competitions.notes')}
            value={view.notes || ''}
            onValueChange={(value) => onDraftChange({ notes: value })}
            disabled={readOnly || isCancelled}
            multiline
            testID={`competition-notes-${competition.master_id}`}
          />

          <View style={styles.actions}>
            <ActionButton
              label={t('common.save')}
              onPress={onSave}
              variant="primary"
              disabled={readOnly || isCancelled || !draft || Object.keys(draft).length === 0 || saving}
              loading={saving}
              testID={`competition-save-${competition.master_id}`}
            />
            <ActionButton
              label={view.post_meet_report ? t('competitions.editReport') : t('competitions.addReport')}
              onPress={onOpenReport}
              disabled={readOnly || isCancelled}
              testID={`competition-report-${competition.master_id}`}
            />
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  badge: {
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  body: {
    gap: 10,
    paddingTop: 6,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  totalLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
})
