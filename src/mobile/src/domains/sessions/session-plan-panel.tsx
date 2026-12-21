import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useWeightUnit } from '@/domains/settings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import {
  formatPlannedPrescription,
  type ActiveDayOptionMeta,
  type PlannedExerciseWithPlan,
  type SessionAlternative,
} from './session-plan'
import {
  shouldShowActivePlanSection,
  shouldShowActivePlanSwapHint,
  shouldShowSessionHeaderCard,
  trimmedCoachCue,
  visibleSubstitutes,
} from './session-plan-visibility'

export function SessionCoachCueCard({
  coachNotes,
  alternatives,
  activeDayMeta,
  disabled,
  swapping,
  onSwapDay,
}: {
  coachNotes?: string
  alternatives: SessionAlternative[]
  activeDayMeta: ActiveDayOptionMeta
  disabled: boolean
  swapping: boolean
  onSwapDay: (alternativeIndex: number) => void
}) {
  const colors = useThemeColors()
  const trimmedCue = trimmedCoachCue(coachNotes)
  if (!shouldShowSessionHeaderCard(coachNotes, alternatives)) return null

  return (
    <SurfaceCard testID="session-plan-header-card" style={styles.card}>
      {trimmedCue ? (
        <View
          testID="session-coach-cue"
          style={[
            styles.coachCueBox,
            {
              backgroundColor: colors.accentBlueDim,
              borderLeftColor: colors.accent,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.coachCueHeader}>
            <AppIcon ios="pin.fill" android="push_pin" size={13} color={colors.accent} />
            <Text style={[styles.coachCueLabel, { color: colors.accent }]}>{t('sessions.coachDayFocus')}</Text>
          </View>
          <Text style={[styles.coachCueText, { color: colors.textPrimary }]}>{trimmedCue}</Text>
        </View>
      ) : null}

      {alternatives.length > 0 ? (
        <View style={styles.dayAltSection} testID="session-day-alternatives">
          <View style={styles.dayAltHeader}>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.dayAlternatives')}</Text>
            <View style={[styles.activePill, { backgroundColor: colors.accentBlueDim }]}>
              <Text style={[styles.activePillText, { color: colors.accent }]} numberOfLines={1}>
                {activeDayMeta.label}
              </Text>
            </View>
          </View>
          <View style={styles.dayAltList}>
            {alternatives.map((alternative, index) => {
              const cue = trimmedCoachCue(alternative.coach_notes)
              const count = alternative.planned_exercises?.length ?? 0
              const inactive = disabled || swapping
              return (
                <Pressable
                  key={alternative.id || `day-alt-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: inactive, busy: swapping }}
                  testID={`session-day-swap-${alternative.id || index}`}
                  disabled={inactive}
                  onPress={() => onSwapDay(index)}
                  style={({ pressed }) => [
                    styles.dayAltButton,
                    {
                      backgroundColor: colors.bgElevated,
                      borderColor: colors.borderSubtle,
                      opacity: inactive ? 0.55 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <View style={styles.dayAltContent}>
                    <View style={styles.dayAltTitleRow}>
                      <Text style={[styles.dayAltLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                        {alternative.label}
                      </Text>
                      <Text style={[styles.dayAltMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                        {count === 1 ? t('sessions.oneExercise') : `${count} ${t('sessions.exercises')}`}
                      </Text>
                    </View>
                    {cue ? (
                      <Text style={[styles.dayAltCue, { color: colors.textMuted }]} numberOfLines={1}>
                        {cue}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.swapTag, { backgroundColor: colors.accentBlueDim }]}>
                    {swapping ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : (
                      <AppIcon ios="arrow.triangle.2.circlepath" android="swap_horiz" size={14} color={colors.accent} />
                    )}
                    <Text style={[styles.swapTagText, { color: colors.accent }]}>
                      {swapping ? t('sessions.swapBusy') : t('sessions.swapDayAction')}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
          </View>
        </View>
      ) : null}
    </SurfaceCard>
  )
}

export function SessionActivePlanSection({
  plannedExercises,
  unmatchedIndices,
  dayAlternatives = [],
  disabled,
  swapping,
  onSwapExercise,
  onLogPlannedExercise,
}: {
  plannedExercises: PlannedExerciseWithPlan[]
  unmatchedIndices: number[]
  dayAlternatives?: SessionAlternative[]
  disabled: boolean
  swapping: boolean
  onSwapExercise: (plannedIndex: number, alternativeIndex: number) => void
  onLogPlannedExercise: (plannedIndex: number) => void
}) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  if (!shouldShowActivePlanSection(plannedExercises, unmatchedIndices, dayAlternatives)) return null
  const showSwapHint = shouldShowActivePlanSwapHint(plannedExercises, unmatchedIndices, dayAlternatives)

  return (
    <SurfaceCard testID="session-active-plan-card" style={styles.card}>
      <View style={styles.activePlanHeader}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.activePlanHeading')}</Text>
        {showSwapHint ? (
          <Text style={[styles.activePlanHint, { color: colors.textSecondary }]}>
            {t('sessions.activePlanSyncHint')}
          </Text>
        ) : null}
      </View>

      {unmatchedIndices.map(plannedIndex => {
        const planned = plannedExercises[plannedIndex]
        if (!planned) return null
        const cue = trimmedCoachCue(planned.coach_notes)
        const substitutes = visibleSubstitutes(planned.alternatives)
        return (
          <View
            key={`${planned.id ?? planned.name}-${plannedIndex}`}
            style={[styles.plannedRow, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}
            testID={`session-active-plan-item-${plannedIndex}`}
          >
            <View style={styles.plannedTopRow}>
              <View style={styles.plannedInfo}>
                <Text style={[styles.plannedName, { color: colors.textPrimary }]} numberOfLines={2}>
                  {planned.name}
                </Text>
                <Text style={[styles.plannedMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                  {formatPlannedPrescription(planned, unit)}
                </Text>
              </View>
              {!disabled ? (
                <Pressable
                  accessibilityRole="button"
                  testID={`session-active-plan-log-${plannedIndex}`}
                  onPress={() => onLogPlannedExercise(plannedIndex)}
                  style={({ pressed }) => [
                    styles.logButton,
                    { backgroundColor: colors.accentBlueDim, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <AppIcon ios="plus" android="add" size={14} color={colors.accent} />
                  <Text style={[styles.logButtonText, { color: colors.accent }]}>
                    {t('sessions.logPlannedExercise')}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {cue ? (
              <View
                style={[
                  styles.coachCueBox,
                  styles.coachCueCompact,
                  {
                    backgroundColor: colors.accentBlueDim,
                    borderLeftColor: colors.accent,
                    borderColor: colors.borderSubtle,
                  },
                ]}
                testID={`session-active-plan-cue-${plannedIndex}`}
              >
                <Text style={[styles.coachCueLabel, { color: colors.accent }]}>{t('sessions.coachCue')}</Text>
                <Text style={[styles.coachCueText, { color: colors.textPrimary }]}>{cue}</Text>
              </View>
            ) : null}

            {substitutes.length > 0 ? (
              <View style={styles.subChipRow} testID={`session-active-plan-subs-${plannedIndex}`}>
                <Text style={[styles.subLabel, { color: colors.textMuted }]}>{t('sessions.substitutesLabel')}</Text>
                <View style={styles.subChips}>
                  {substitutes.map((substitute, subIndex) => {
                    const inactive = disabled || swapping
                    return (
                      <Pressable
                        key={`${substitute.id ?? substitute.name}-${subIndex}`}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: inactive, busy: swapping }}
                        testID={`session-active-plan-swap-${plannedIndex}-${subIndex}`}
                        disabled={inactive}
                        onPress={() => onSwapExercise(plannedIndex, subIndex)}
                        style={({ pressed }) => [
                          styles.subChip,
                          {
                            backgroundColor: colors.bgSurface,
                            borderColor: colors.borderSubtle,
                            opacity: inactive ? 0.55 : pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <AppIcon ios="arrow.left.arrow.right" android="swap_horiz" size={13} color={colors.accent} />
                        <Text style={[styles.subChipName, { color: colors.textPrimary }]} numberOfLines={1}>
                          {substitute.name}
                        </Text>
                        <Text style={[styles.subChipMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                          {formatPlannedPrescription(substitute, unit)}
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
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
  },
  coachCueBox: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  coachCueCompact: {
    paddingVertical: 6,
  },
  coachCueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  coachCueLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  coachCueText: {
    fontSize: 13,
    lineHeight: 18,
  },
  dayAltSection: {
    gap: 8,
  },
  dayAltHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  activePill: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: '58%',
  },
  activePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  dayAltList: {
    gap: 8,
  },
  dayAltButton: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dayAltContent: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  dayAltTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayAltLabel: {
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  dayAltMeta: {
    fontSize: 12,
  },
  dayAltCue: {
    fontSize: 12,
    lineHeight: 16,
  },
  swapTag: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  swapTagText: {
    fontSize: 12,
    fontWeight: '700',
  },
  activePlanHeader: {
    gap: 2,
  },
  activePlanHint: {
    fontSize: 12,
    lineHeight: 16,
  },
  plannedRow: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  plannedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  plannedInfo: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  plannedName: {
    fontSize: 14,
    fontWeight: '700',
  },
  plannedMeta: {
    fontSize: 12,
  },
  logButton: {
    minHeight: 34,
    borderRadius: 8,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  logButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  subChipRow: {
    gap: 6,
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  subChips: {
    gap: 6,
  },
  subChip: {
    minHeight: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subChipName: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  subChipMeta: {
    fontSize: 12,
  },
})
