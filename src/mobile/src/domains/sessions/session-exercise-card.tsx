import type { Exercise, ExerciseSetData } from '@powerlifting/types'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { normalizeSetData } from './api'

export interface SessionExerciseCardProps {
  exercise: Exercise
  exerciseIndex: number
  disabled: boolean
  draftFor: (key: string) => string
  onDraftChange: (key: string, text: string) => void
  onSetChange: (exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => void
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
  draftFor,
  onDraftChange,
  onSetChange,
}: SessionExerciseCardProps) {
  const colors = useThemeColors()
  const setData = normalizeSetData(exercise)

  return (
    <View
      testID={`session-exercise-${exerciseIndex}`}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      <View style={styles.cardHeader}>
        <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={2}>
          {exercise.name}
        </Text>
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
        <View key={setIndex} style={styles.setRow} testID={`session-set-${exerciseIndex}-${setIndex}`}>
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
      ))}

      {exercise.set_statuses?.some(status => status === 'failed') ? (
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
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
