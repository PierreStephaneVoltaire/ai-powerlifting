import type { Exercise, ExerciseSetData, SetStatus } from '@powerlifting/types'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { normalizeFailedSetReasons, normalizeSetData, normalizeSetStatuses } from './api'
import { SetStatusChip } from './set-status'
import { failedSetReasonSummary, FAILED_SET_REASON_LABEL_KEYS } from './set-status-model'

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

function formatTarget(exercise: Exercise): string {
  const load = exercise.kg !== null && exercise.kg !== undefined ? ` @ ${exercise.kg} kg` : ''
  const rpe = exercise.rpe_target !== null && exercise.rpe_target !== undefined ? ` @ RPE ${exercise.rpe_target}` : ''
  return `${exercise.sets} × ${exercise.reps ?? '--'}${load}${rpe}`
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
  const setData = normalizeSetData(exercise)
  const statuses = normalizeSetStatuses(exercise, sessionCompleted)
  const failedReasons = normalizeFailedSetReasons(exercise, statuses)

  return (
    <View
      testID={`session-exercise-${exerciseIndex}`}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      <View style={styles.cardHeader}>
        <View style={styles.headerRow}>
          <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={2}>
            {exercise.name}
          </Text>
          {onAutoRegulatePress ? (
            <Pressable
              accessibilityRole="button"
              testID={`exercise-auto-regulate-${exerciseIndex}`}
              onPress={onAutoRegulatePress}
              style={({ pressed }) => [styles.regulateButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.regulateButtonText, { color: colors.accent }]}>{t('sessions.autoRegulationAction')}</Text>
            </Pressable>
          ) : null}
          {onHistoryPress ? (
            <Pressable
              accessibilityRole="button"
              testID={`exercise-history-${exerciseIndex}`}
              onPress={onHistoryPress}
              hitSlop={8}
              style={({ pressed }) => [styles.historyButton, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.historyButtonText, { color: colors.accent }]}>{t('sessions.exerciseHistory')}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={[styles.target, { color: colors.textSecondary }, tabularNums]}>
          {formatTarget(exercise)}
        </Text>
      </View>

      <View style={styles.gridHeader}>
        <Text style={[styles.gridColumn, styles.gridColumnNarrow, { color: colors.textMuted }]}>
          {t('sessions.setLabel')}
        </Text>
        <Text style={[styles.gridColumn, { color: colors.textMuted }]}>{t('sessions.repsLabel')}</Text>
        <Text style={[styles.gridColumn, { color: colors.textMuted }]}>{t('sessions.weightLabel')}</Text>
        <Text style={[styles.gridColumn, { color: colors.textMuted }]}>{t('sessions.rpeLabel')}</Text>
      </View>

      {setData.map((set, setIndex) => (
        <View key={setIndex} style={styles.setBlock} testID={`session-set-${exerciseIndex}-${setIndex}`}>
          <View style={styles.setRow}>
            <Text style={[styles.gridColumn, styles.gridColumnNarrow, { color: colors.textSecondary }, tabularNums]}>
              {setIndex + 1}
            </Text>
            <TextInput
              value={draftFor(`${exerciseIndex}:${setIndex}:reps`)}
              onChangeText={text => onDraftChange(`${exerciseIndex}:${setIndex}:reps`, text)}
              editable={!disabled}
              keyboardType="numeric"
              placeholder="--"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`${t('sessions.repsLabel')} ${setIndex + 1}`}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
            />
            <TextInput
              value={draftFor(`${exerciseIndex}:${setIndex}:kg`)}
              onChangeText={text => onDraftChange(`${exerciseIndex}:${setIndex}:kg`, text)}
              editable={!disabled}
              keyboardType="decimal-pad"
              placeholder="--"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`${t('sessions.weightLabel')} ${setIndex + 1}`}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
            />
            <TextInput
              value={draftFor(`${exerciseIndex}:${setIndex}:rpe`)}
              onChangeText={text => onDraftChange(`${exerciseIndex}:${setIndex}:rpe`, text)}
              editable={!disabled}
              keyboardType="decimal-pad"
              placeholder="--"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`${t('sessions.rpeLabel')} ${setIndex + 1}`}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
            />
          </View>
          <View style={styles.setFooter}>
            <SetStatusChip
              exerciseIndex={exerciseIndex}
              setIndex={setIndex}
              status={statuses[setIndex] ?? 'pending'}
              sessionCompleted={sessionCompleted}
              disabled={disabled}
              onStatusChange={onStatusChange}
              onRequestReasons={onRequestReasons}
            />
            {statuses[setIndex] === 'failed' && failedReasons[setIndex]?.length ? (
              <Text style={[styles.reasonText, { color: colors.destructive }]} numberOfLines={2}>
                {failedSetReasonSummary(failedReasons[setIndex], reason => t(FAILED_SET_REASON_LABEL_KEYS[reason]))}
              </Text>
            ) : null}
          </View>
        </View>
      ))}

      {statuses.some(status => status === 'failed') ? (
        <View style={styles.failedRow}>
          <Text style={{ color: colors.destructive, fontSize: 12 }}>
            {t('publicProfile.failedSets')}
          </Text>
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
  cardHeader: {
    gap: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  historyButton: {
    minHeight: 28,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  regulateButton: {
    minHeight: 28,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  regulateButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  historyButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  exerciseName: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  target: {
    fontSize: 12,
  },
  gridHeader: {
    flexDirection: 'row',
    gap: 8,
  },
  gridColumn: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  gridColumnNarrow: {
    flex: 0.5,
  },
  setBlock: {
    gap: 6,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  setFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 4,
  },
  reasonText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    fontSize: 15,
    textAlign: 'center',
  },
  failedRow: {
    paddingTop: 2,
  },
})