import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { GlossaryExercise } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { MUSCLE_LABELS } from './model'

export interface ExerciseRowProps {
  exercise: GlossaryExercise
  readOnly?: boolean
  onEdit: () => void
  onArchiveToggle: () => void
  onDelete: () => void
}

export function ExerciseRow({
  exercise,
  readOnly = false,
  onEdit,
  onArchiveToggle,
  onDelete,
}: ExerciseRowProps) {
  const colors = useThemeColors()
  const [expanded, setExpanded] = useState(false)
  const muscles = exercise.primary_muscles ?? []
  const e1rm = exercise.e1rm_estimate?.value_kg ?? null
  const fatigue = exercise.fatigue_profile

  return (
    <View
      testID={`exercise-row-${exercise.id}`}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: exercise.archived ? 0.6 : 1 }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        testID={`exercise-toggle-${exercise.id}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>
          {exercise.name}
        </Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
          {exercise.category || '—'}{exercise.equipment ? ` · ${exercise.equipment}` : ''}
          {e1rm != null ? ` · e1RM ${e1rm}` : ''}
        </Text>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          {muscles.length > 0 ? (
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('glossary.muscles')}
            </Text>
          ) : null}
          {muscles.length > 0 ? (
            <View style={styles.chips}>
              {muscles.map((muscle) => (
                <View key={muscle} style={[styles.chip, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                  <Text style={[styles.chipText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {`${MUSCLE_LABELS[muscle] ?? muscle}`}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {fatigue ? (
            <Text style={[styles.sectionLabel, { color: colors.textMuted }, tabularNums]}>
              {t('glossary.fatigueProfile', {
                central: String(Math.round(fatigue.axial * 100)),
                local: String(Math.round(fatigue.neural * 100)),
                injury: String(Math.round(fatigue.peripheral * 100)),
                technical: String(Math.round(fatigue.systemic * 100)),
              })}
            </Text>
          ) : null}
          {exercise.video_url ? (
            <Text style={[styles.videoLabel, { color: colors.accent }]} numberOfLines={1}>
              {exercise.video_url}
            </Text>
          ) : null}
          {exercise.description ? (
            <Text style={[styles.description, { color: colors.textSecondary }]} numberOfLines={3}>
              {exercise.description}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              testID={`exercise-edit-${exercise.id}`}
              disabled={readOnly}
              onPress={onEdit}
              style={({ pressed }) => [
                styles.actionButton,
                { borderColor: colors.accent, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
                {t('common.edit')}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              testID={`exercise-archive-${exercise.id}`}
              disabled={readOnly}
              onPress={onArchiveToggle}
              style={({ pressed }) => [
                styles.actionButton,
                { borderColor: colors.borderSubtle, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                {exercise.archived ? t('glossary.unarchive') : t('glossary.archive')}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              testID={`exercise-delete-${exercise.id}`}
              disabled={readOnly}
              onPress={onDelete}
              style={({ pressed }) => [
                styles.actionButton,
                { borderColor: colors.destructive, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={{ color: colors.destructive, fontSize: 12, fontWeight: '700' }}>
                {t('common.delete')}
              </Text>
            </Pressable>
          </View>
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
    gap: 6,
  },
  name: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
  },
  body: {
    gap: 6,
    paddingTop: 4,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  videoLabel: {
    fontSize: 12,
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  actionButton: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
