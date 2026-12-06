import { useState } from 'react'
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import type { GlossaryExercise, MuscleGroup } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ChoiceChips, NumberField, TextField } from '@/domains/competitions'
import {
  CATEGORY_LIST,
  EQUIPMENT_LIST,
  MUSCLE_LIST,
  MUSCLE_LABELS,
} from './model'

export interface ExerciseEditorModalProps {
  exercise: GlossaryExercise | null
  onClose: () => void
  onSave: (exercise: Partial<GlossaryExercise> & { name: string }) => Promise<void>
}


export function ExerciseEditorModal({
  exercise,
  onClose,
  onSave,
}: ExerciseEditorModalProps) {
  const colors = useThemeColors()
  const [name, setName] = useState(exercise?.name ?? '')
  const [category, setCategory] = useState(exercise?.category ?? '')
  const [equipment, setEquipment] = useState(exercise?.equipment ?? '')
  const [videoUrl, setVideoUrl] = useState(exercise?.video_url ?? '')
  const [description, setDescription] = useState(exercise?.description ?? '')
  const [howTo, setHowTo] = useState(exercise?.how_to_perform ?? '')
  const [whyDo, setWhyDo] = useState(exercise?.why_do_it ?? '')
  const [axial, setAxial] = useState(String(exercise?.fatigue_profile?.axial ?? 0))
  const [neural, setNeural] = useState(String(exercise?.fatigue_profile?.neural ?? 0))
  const [peripheral, setPeripheral] = useState(String(exercise?.fatigue_profile?.peripheral ?? 0))
  const [systemic, setSystemic] = useState(String(exercise?.fatigue_profile?.systemic ?? 0))
  const [squatTransfer, setSquatTransfer] = useState(String(exercise?.lift_transfer?.squat ?? 0))
  const [benchTransfer, setBenchTransfer] = useState(String(exercise?.lift_transfer?.bench ?? 0))
  const [deadliftTransfer, setDeadliftTransfer] = useState(String(exercise?.lift_transfer?.deadlift ?? 0))
  const [e1rm, setE1rm] = useState(String(exercise?.e1rm_estimate?.value_kg ?? ''))
  const [primary, setPrimary] = useState<MuscleGroup[]>(exercise?.primary_muscles ?? [])
  const [secondary, setSecondary] = useState<MuscleGroup[]>(exercise?.secondary_muscles ?? [])
  const [tertiary, setTertiary] = useState<MuscleGroup[]>(exercise?.tertiary_muscles ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  const toggleMuscle = (
    muscle: MuscleGroup,
    setter: React.Dispatch<React.SetStateAction<MuscleGroup[]>>,
  ) => {
    setter((previous) => {
      const exists = previous.includes(muscle)
      if (exists) return previous.filter((entry) => entry !== muscle)
      return [...previous, muscle]
    })
  }

  const parseValue = (text: string): number => {
    const parsed = Number(text.replace(',', '.'))
    return Number.isFinite(parsed) ? parsed : 0
  }

  const submit = async () => {
    if (saving || !name.trim()) return
    setSaving(true)
    setError(false)
    try {
      const payload: Partial<GlossaryExercise> & { name: string } = {
        name: name.trim(),
        category: (category || undefined) as GlossaryExercise['category'] | undefined,
        equipment: (equipment || undefined) as GlossaryExercise['equipment'] | undefined,
        video_url: videoUrl.trim() || undefined,
        description: description.trim() || undefined,
        how_to_perform: howTo.trim() || undefined,
        why_do_it: whyDo.trim() || undefined,
        fatigue_profile: {
          axial: parseValue(axial) / 100,
          neural: parseValue(neural) / 100,
          peripheral: parseValue(peripheral) / 100,
          systemic: parseValue(systemic) / 100,
        },
        fatigue_profile_source: 'manual',
        lift_transfer: {
          squat: parseValue(squatTransfer),
          bench: parseValue(benchTransfer),
          deadlift: parseValue(deadliftTransfer),
          source: 'user',
          reasoning: 'Manually set in the mobile glossary editor.',
        },
        primary_muscles: primary,
        secondary_muscles: secondary,
        tertiary_muscles: tertiary,
      }
      const parsedE1rm = Number(e1rm.replace(',', '.'))
      if (Number.isFinite(parsedE1rm) && parsedE1rm > 0) {
        payload.e1rm_estimate = {
          value_kg: parsedE1rm,
          method: 'manual',
          basis: 'manual',
          confidence: 'high',
          set_at: new Date().toISOString(),
          manually_overridden: true,
        }
      }
      if (exercise?.id) payload.id = exercise.id
      await onSave(payload)
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  const muscleLabel = (muscle: MuscleGroup): string => MUSCLE_LABELS[muscle] ?? muscle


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
              {exercise ? t('glossary.editExercise') : t('glossary.addExercise')}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="exercise-editor-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <TextField
              label={t('glossary.nameLabel')}
              value={name}
              onValueChange={setName}
              placeholder="Exercise name"
              testID="exercise-editor-name"
            />
            <ChoiceChips
              options={[{ value: '', label: '—' }, ...CATEGORY_LIST.map((value) => ({ value, label: value }))]}
              value={category}
              onSelect={setCategory}
              testID="exercise-editor-category"
            />
            <ChoiceChips
              options={[{ value: '', label: '—' }, ...EQUIPMENT_LIST.map((value) => ({ value, label: value }))]}
              value={equipment}
              onSelect={setEquipment}
              testID="exercise-editor-equipment"
            />
            <TextField
              label={t('glossary.videoUrlLabel')}
              value={videoUrl}
              onValueChange={setVideoUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://youtu.be/…"
              testID="exercise-editor-video"
            />
            <TextField
              label={t('glossary.descriptionLabel')}
              value={description}
              onValueChange={setDescription}
              multiline
              testID="exercise-editor-description"
            />
            <TextField
              label={t('glossary.howToLabel')}
              value={howTo}
              onValueChange={setHowTo}
              multiline
              testID="exercise-editor-how-to"
            />
            <TextField
              label={t('glossary.whyDoLabel')}
              value={whyDo}
              onValueChange={setWhyDo}
              multiline
              testID="exercise-editor-why-do"
            />
            <View style={styles.inputRow}>
              <NumberField
                label={t('glossary.axialFatigue')}
                value={Number(axial) || 0}
                onValueChange={(value) => setAxial(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-central"
              />
              <NumberField
                label={t('glossary.neuralFatigue')}
                value={Number(neural) || 0}
                onValueChange={(value) => setNeural(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-local"
              />
            </View>
            <View style={styles.inputRow}>
              <NumberField
                label={t('glossary.peripheralFatigue')}
                value={Number(peripheral) || 0}
                onValueChange={(value) => setPeripheral(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-injury"
              />
              <NumberField
                label={t('glossary.systemicFatigue')}
                value={Number(systemic) || 0}
                onValueChange={(value) => setSystemic(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-technical"
              />
            </View>
            <View style={styles.inputRow}>
              <NumberField
                label={t('glossary.squatTransfer')}
                value={Number(squatTransfer) || 0}
                onValueChange={(value) => setSquatTransfer(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-squat"
              />
              <NumberField
                label={t('glossary.benchTransfer')}
                value={Number(benchTransfer) || 0}
                onValueChange={(value) => setBenchTransfer(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-bench"
              />
              <NumberField
                label={t('glossary.deadliftTransfer')}
                value={Number(deadliftTransfer) || 0}
                onValueChange={(value) => setDeadliftTransfer(value != null ? String(Math.round(value)) : '')}
                testID="exercise-editor-deadlift"
              />
            </View>
            <NumberField
              label={t('glossary.e1rmOverride')}
              value={Number(e1rm) || null}
              onValueChange={(value) => setE1rm(value != null ? String(value) : '')}
              testID="exercise-editor-e1rm"
            />
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('glossary.primaryMuscles')}
            </Text>
            <View style={styles.chips}>
              {MUSCLE_LIST.map((muscle) => {
                const active = primary.includes(muscle)
                return (
                  <Pressable
                    key={muscle}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    onPress={() => toggleMuscle(muscle as MuscleGroup, setPrimary)}
                    testID={`exercise-editor-primary-${muscle}`}
                    style={({ pressed }) => [
                      styles.muscleChip,
                      {
                        borderColor: active ? colors.accent : colors.borderSubtle,
                        backgroundColor: active ? colors.accentBlueDim : colors.bgElevated,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                      {muscleLabel(muscle)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('glossary.secondaryMuscles')}
            </Text>
            <View style={styles.chips}>
              {MUSCLE_LIST.map((muscle) => {
                const active = secondary.includes(muscle)
                return (
                  <Pressable
                    key={muscle}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    onPress={() => toggleMuscle(muscle as MuscleGroup, setSecondary)}
                    testID={`exercise-editor-secondary-${muscle}`}
                    style={({ pressed }) => [
                      styles.muscleChip,
                      {
                        borderColor: active ? colors.accent : colors.borderSubtle,
                        backgroundColor: active ? colors.accentBlueDim : colors.bgElevated,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                      {muscleLabel(muscle)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('glossary.tertiaryMuscles')}
            </Text>
            <View style={styles.chips}>
              {MUSCLE_LIST.map((muscle) => {
                const active = tertiary.includes(muscle)
                return (
                  <Pressable
                    key={muscle}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    onPress={() => toggleMuscle(muscle as MuscleGroup, setTertiary)}
                    testID={`exercise-editor-tertiary-${muscle}`}
                    style={({ pressed }) => [
                      styles.muscleChip,
                      {
                        borderColor: active ? colors.accent : colors.borderSubtle,
                        backgroundColor: active ? colors.accentBlueDim : colors.bgElevated,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                      {muscleLabel(muscle)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            {error ? (
              <Text style={{ color: colors.destructive, fontSize: 13 }}>
                {t('glossary.saveFailed')}
              </Text>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                testID="exercise-editor-cancel"
                onPress={onClose}
                style={({ pressed }) => [styles.cancelButton, { borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '700' }}>{t('common.cancel')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="exercise-editor-save"
                disabled={saving || !name.trim()}
                onPress={() => void submit()}
                style={({ pressed }) => [styles.saveButton, { backgroundColor: colors.accent, opacity: saving || !name.trim() ? 0.5 : pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: '700' }}>{t('common.save')}</Text>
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
  inputRow: {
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  muscleChip: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
