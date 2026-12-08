import type { Exercise, ExerciseSetData, SetStatus } from '@powerlifting/types'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { MenuView, type MenuAction } from '@expo/ui/community/menu'
import { t } from '@/i18n/strings'
import { formatWeightWithUnit, type WeightUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { useThemeColors, tabularNums, type ThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { normalizeFailedSetReasons, normalizeSetData, normalizeSetStatuses } from './api'
import { failedSetReasonSummary, FAILED_SET_REASON_LABEL_KEYS, SET_STATUS_LABEL_KEYS, SET_STATUS_ORDER, displaySetStatus } from './set-status-model'

export interface SessionExerciseCardProps {
  exercise: Exercise
  exerciseIndex: number
  disabled: boolean
  sessionCompleted: boolean
  draftFor: (key: string) => string
  onDraftChange: (key: string, text: string) => void
  onSetChange: (exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => void
  onStatusChange: (exerciseIndex: number, setIndex: number, status: SetStatus) => void
  onRequestReasons: (exerciseIndex: number, setIndex: number) => void
  onHistoryPress?: () => void
  onAutoRegulatePress?: () => void
}

type Discipline = 'squat' | 'bench' | 'deadlift'

function disciplineFor(exercise: Exercise): Discipline | null {
  const name = exercise.name.toLowerCase()
  if (name.includes('squat')) return 'squat'
  if (name.includes('bench') || name.includes('press') || name.includes('chest') || name.includes('pec')) return 'bench'
  if (name.includes('deadlift') || name.includes('dead lift') || name.includes('clean') || name.includes('snatch')) return 'deadlift'
  return null
}

function statusPalette(status: SetStatus, colors: ThemeColors): { background: string; text: string } {
  if (status === 'completed') return { background: colors.statusCompletedDim, text: colors.statusCompleted }
  if (status === 'failed') return { background: colors.statusFailedDim, text: colors.statusFailed }
  if (status === 'skipped') return { background: colors.statusSkippedDim, text: colors.statusSkipped }
  return { background: 'transparent', text: colors.textMuted }
}

function formatTarget(exercise: Exercise, unit: WeightUnit): string {
  const setData = normalizeSetData(exercise)
  const isMixed = setData.length > 1 && setData.some(
    (set) => set.reps !== setData[0]?.reps || set.kg !== setData[0]?.kg,
  )
  if (isMixed) {
    const groups: { count: number; reps: number | null; kg: number | null }[] = []
    for (const set of setData) {
      const last = groups[groups.length - 1]
      if (last && last.reps === set.reps && last.kg === set.kg) {
        last.count += 1
      } else {
        groups.push({ count: 1, reps: set.reps, kg: set.kg })
      }
    }
    return groups
      .map((group) => `${group.count} × ${group.reps ?? '--'}${group.kg != null ? ` @ ${formatWeightWithUnit(group.kg, unit)}` : ''}`)
      .join(', ')
  }
  const parts: string[] = [`${exercise.sets} × ${exercise.reps ?? '--'}`]
  if (exercise.kg !== null && exercise.kg !== undefined) parts.push(`@ ${formatWeightWithUnit(exercise.kg, unit)}`)
  if (exercise.rpe_target !== null && exercise.rpe_target !== undefined) parts.push(`RPE ${exercise.rpe_target}`)
  return parts.join(' · ')
}

export function SessionExerciseCard({
  exercise,
  exerciseIndex,
  disabled,
  sessionCompleted,
  draftFor,
  onDraftChange,
  onSetChange,
  onStatusChange,
  onRequestReasons,
  onHistoryPress,
  onAutoRegulatePress,
}: SessionExerciseCardProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const setData = normalizeSetData(exercise)
  const statuses = normalizeSetStatuses(exercise, sessionCompleted)
  const failedReasons = normalizeFailedSetReasons(exercise, statuses)
  const discipline = disciplineFor(exercise)
  const disciplineColor =
    discipline === 'squat' ? colors.liftSquat
    : discipline === 'bench' ? colors.liftBench
    : discipline === 'deadlift' ? colors.liftDeadlift
    : colors.textMuted

  return (
    <SurfaceCard testID={`session-exercise-${exerciseIndex}`} style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={[styles.disciplineDot, { backgroundColor: disciplineColor }]} />
        <View style={styles.headerText}>
          <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={2}>
            {exercise.name}
          </Text>
          <Text style={[styles.target, { color: colors.textSecondary }, tabularNums]}>
            {formatTarget(exercise, unit)}
          </Text>
        </View>
        {onAutoRegulatePress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('sessions.autoRegulationAction')}
            testID={`exercise-auto-regulate-${exerciseIndex}`}
            onPress={onAutoRegulatePress}
            hitSlop={6}
            style={({ pressed }) => [styles.historyButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="slider.horizontal.3" android="tune" size={17} color={colors.accent} />
          </Pressable>
        ) : null}
        {onHistoryPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('sessions.exerciseHistory')}
            testID={`exercise-history-${exerciseIndex}`}
            onPress={onHistoryPress}
            hitSlop={6}
            style={({ pressed }) => [styles.historyButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="clock.arrow.circlepath" android="history" size={17} color={colors.accent} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.gridHeader}>
        <Text style={[styles.gridColumn, styles.gridColumnNarrow, { color: colors.textMuted }]} numberOfLines={1}>
          {t('sessions.setLabel')}
        </Text>
        <Text style={[styles.gridColumn, styles.gridColumnWeight, { color: colors.textMuted }]}>{unit}</Text>
        <Text style={[styles.gridColumn, { color: colors.textMuted }]}>{t('sessions.repsLabel')}</Text>
        <Text style={[styles.gridColumn, { color: colors.textMuted }]}>{t('sessions.rpeLabel')}</Text>
        <Text style={[styles.gridColumn, styles.gridColumnStatus, { color: colors.textMuted }]}>
          {t('sessions.setStatus.label')}
        </Text>
      </View>

      {setData.map((set, setIndex) => {
        const status = statuses[setIndex] ?? 'pending'
        const shownStatus = displaySetStatus(status, sessionCompleted)
        const palette = statusPalette(shownStatus, colors)
        const actions: MenuAction[] = SET_STATUS_ORDER.map(option => ({
          id: option,
          title: t(SET_STATUS_LABEL_KEYS[option]),
          state: option === shownStatus ? ('on' as const) : ('off' as const),
        }))
        if (status === 'failed') {
          actions.push({
            id: 'edit-reasons',
            title: t('sessions.failureReasons.edit'),
          })
        }
        const rowTint = shownStatus === 'completed'
          ? colors.statusCompletedDim
          : shownStatus === 'failed'
            ? colors.statusFailedDim
            : shownStatus === 'skipped'
              ? colors.statusSkippedDim
              : 'transparent'
        return (
          <View key={setIndex} style={styles.setBlock} testID={`session-set-${exerciseIndex}-${setIndex}`}>
            <View style={[styles.setRow, rowTint !== 'transparent' && { backgroundColor: rowTint }]}>
              <Text style={[styles.gridColumn, styles.gridColumnNarrow, { color: colors.textSecondary }, tabularNums]}>
                {setIndex + 1}
              </Text>
              <TextInput
                value={draftFor(`${exerciseIndex}:${setIndex}:kg`)}
                onChangeText={text => onDraftChange(`${exerciseIndex}:${setIndex}:kg`, text)}
                editable={!disabled}
                keyboardType="decimal-pad"
                placeholder="--"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={`${unit} ${setIndex + 1}`}
                style={[styles.input, styles.inputWeight, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }, tabularNums]}
              />
              <TextInput
                value={draftFor(`${exerciseIndex}:${setIndex}:reps`)}
                onChangeText={text => onDraftChange(`${exerciseIndex}:${setIndex}:reps`, text)}
                editable={!disabled}
                keyboardType="number-pad"
                placeholder="--"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={`${t('sessions.repsLabel')} ${setIndex + 1}`}
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }, tabularNums]}
              />
              <TextInput
                value={draftFor(`${exerciseIndex}:${setIndex}:rpe`)}
                onChangeText={text => onDraftChange(`${exerciseIndex}:${setIndex}:rpe`, text)}
                editable={!disabled}
                keyboardType="decimal-pad"
                placeholder="--"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={`${t('sessions.rpeLabel')} ${setIndex + 1}`}
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }, tabularNums]}
              />
              <View style={styles.gridColumnStatus}>
                <MenuView
                  title={`${t('sessions.setStatus.label')} ${setIndex + 1}`}
                  actions={actions}
                  onPressAction={event => {
                    const id = event.nativeEvent.event
                    if (id === 'edit-reasons') {
                      onRequestReasons(exerciseIndex, setIndex)
                      return
                    }
                    if (id === 'completed' || id === 'pending' || id === 'failed' || id === 'skipped') {
                      onStatusChange(exerciseIndex, setIndex, id)
                      if (id === 'failed') onRequestReasons(exerciseIndex, setIndex)
                    }
                  }}
                  testID={`set-status-${exerciseIndex}-${setIndex}`}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t('sessions.setStatus.label')} ${setIndex + 1}: ${t(SET_STATUS_LABEL_KEYS[shownStatus])}`}
                    disabled={disabled}
                    style={({ pressed }) => [
                      styles.statusBadge,
                      { backgroundColor: palette.background, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Text style={[styles.statusBadgeText, { color: palette.text }]} numberOfLines={1}>
                      {t(SET_STATUS_LABEL_KEYS[shownStatus])}
                    </Text>
                  </Pressable>
                </MenuView>
              </View>
            </View>
            {status === 'failed' && failedReasons[setIndex]?.length ? (
              <Text style={[styles.reasonText, { color: colors.destructive }]} numberOfLines={2}>
                {failedSetReasonSummary(failedReasons[setIndex], reason => t(FAILED_SET_REASON_LABEL_KEYS[reason]))}
              </Text>
            ) : null}
          </View>
        )
      })}

      {statuses.some(status => status === 'failed') ? (
        <View style={styles.failedRow}>
          <Text style={{ color: colors.destructive, fontSize: 12 }}>
            {t('publicProfile.failedSets')}
          </Text>
        </View>
      ) : null}
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  disciplineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 5,
  },
  headerText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  exerciseName: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  target: {
    fontSize: 12,
  },
  historyButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridHeader: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 4,
  },
  gridColumn: {
    flex: 1,
    minWidth: 0,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  gridColumnNarrow: {
    flex: undefined,
    flexGrow: 0,
    flexShrink: 0,
    width: 30,
  },
  gridColumnWeight: {
    flex: 1.35,
  },
  gridColumnStatus: {
    flex: 1.3,
    minWidth: 0,
    justifyContent: 'center',
  },
  setBlock: {
    gap: 4,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  statusBadge: {
    minHeight: 34,
    borderRadius: 9,
    borderCurve: 'continuous',
    paddingHorizontal: 6,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  reasonText: {
    fontSize: 12,
    lineHeight: 16,
    paddingLeft: 4,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
    fontSize: 14,
    textAlign: 'center',
  },
  inputWeight: {
    flex: 1.35,
  },
  failedRow: {
    paddingTop: 2,
  },
})
