import type { Exercise } from '@powerlifting/types'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { BottomSheet } from '@expo/ui'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { normalizeSetData } from './api'
import { PlateLoadoutView } from './plate-loadout-view'
import { PercentRpeView } from './percent-rpe-view'
import type { RpeTable } from './toolkit-calcs'

export interface SessionToolkitModalProps {
  visible: boolean
  onClose: () => void
  exercises: Exercise[]
  rpeTable?: RpeTable
  directPlates?: boolean
  barbell?: boolean
}

type ToolkitPhase = 'choose' | 'plates' | 'percent'

export function deriveSetE1rm(exercise: Exercise): number | null {
  const first = normalizeSetData(exercise)[0]
  const kg = first?.kg
  const reps = first?.reps
  if (kg == null || reps == null) return null
  if (!Number.isFinite(kg) || kg <= 0 || !Number.isFinite(reps) || reps <= 0) return null
  return Number((kg * (1 + reps / 30)).toFixed(1))
}

function firstSetKg(exercise: Exercise): number | null {
  const first = normalizeSetData(exercise)[0]
  const kg = first?.kg
  return kg != null && Number.isFinite(kg) && kg > 0 ? kg : null
}

function firstSetReps(exercise: Exercise): number | null {
  const first = normalizeSetData(exercise)[0]
  const reps = first?.reps
  return reps != null && Number.isFinite(reps) && reps > 0 ? reps : null
}

export function SessionToolkitModal({ visible, onClose, exercises, rpeTable = 'rts', directPlates = false, barbell = true }: SessionToolkitModalProps) {
  const colors = useThemeColors()
  const [phase, setPhase] = useState<ToolkitPhase>(directPlates ? 'plates' : 'choose')
  const [exerciseIndex, setExerciseIndex] = useState(0)

  const exercise = exercises[exerciseIndex] ?? null

  const closeAll = () => {
    setPhase(directPlates ? 'plates' : 'choose')
    onClose()
  }

  const openPhase = (next: ToolkitPhase, index: number) => {
    setExerciseIndex(index)
    setPhase(next)
  }

  return (
    <>
        <BottomSheet
          isPresented={visible && phase === 'choose'}
          onDismiss={() => {
            if (phase === 'choose') closeAll()
          }}
          snapPoints={['full']}
          contentPadding={0}
          testID="toolkit-chooser-sheet"
        >
          <View testID="toolkit-chooser">
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                {t('sessions.toolkit')}
              </Text>
              <Pressable
                accessibilityRole="button"
                testID="toolkit-chooser-close"
                onPress={closeAll}
                style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                {t('sessions.toolkitChooseExercise')}
              </Text>
              {exercises.length === 0 ? (
                <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                  {t('sessions.noExercises')}
                </Text>
              ) : (
                exercises.map((item, index) => {
                  const e1rm = deriveSetE1rm(item)
                  return (
                    <View
                      key={item.id ?? `${item.name}-${index}`}
                      testID={`toolkit-exercise-${index}`}
                      style={[styles.exerciseRow, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                    >
                      <View style={styles.exerciseMeta}>
                        <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={[styles.exerciseE1rm, { color: colors.textSecondary }, tabularNums]}>
                          {e1rm != null
                            ? `${t('sessions.toolkitEstimated1rm')} ${e1rm} kg`
                            : t('sessions.toolkitNoE1rmShort')}
                        </Text>
                      </View>
                      <View style={styles.exerciseActions}>
                        <Pressable
                          accessibilityRole="button"
                          testID={`toolkit-open-plates-${index}`}
                          onPress={() => openPhase('plates', index)}
                          style={({ pressed }) => [styles.actionButton, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
                        >
                          <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>
                            {t('sessions.toolkitPlates')}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          testID={`toolkit-open-percent-${index}`}
                          onPress={() => openPhase('percent', index)}
                          style={({ pressed }) => [styles.actionButton, { backgroundColor: colors.bgBase, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 }]}
                        >
                          <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
                            {t('sessions.toolkitPercentRpe')}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  )
                })
              )}
            </ScrollView>
          </View>
        </BottomSheet>

      <PlateLoadoutView
        key={`plates-${exerciseIndex}`}
        visible={visible && phase === 'plates'}
        onClose={closeAll}
        initialTargetKg={exercise ? firstSetKg(exercise) : null}
        barbell={barbell}
      />

      <PercentRpeView
        key={`percent-${exerciseIndex}`}
        visible={visible && phase === 'percent'}
        onClose={closeAll}
        e1rmKg={exercise ? deriveSetE1rm(exercise) : null}
        reps={exercise ? firstSetReps(exercise) : null}
        table={rpeTable}
      />
    </>
  )
}

const styles = StyleSheet.create({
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
    paddingBottom: 2,
  },
  exerciseRow: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  exerciseMeta: {
    gap: 2,
  },
  exerciseName: {
    fontSize: 15,
    fontWeight: '600',
  },
  exerciseE1rm: {
    fontSize: 12,
  },
  exerciseActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
  },
})
