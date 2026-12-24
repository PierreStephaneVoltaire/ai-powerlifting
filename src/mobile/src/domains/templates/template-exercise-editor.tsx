import type { LoadType } from '@powerlifting/types'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ActionButton, Badge, FieldLabel, NumericField, TextField, cardStyle } from './templates-ui'
import {
  clampRpe,
  coachNoteText,
  parseNumberInput,
  templateExerciseRepMode,
  type TemplateExerciseAlternative,
  type TemplateExerciseWithPlan,
  type TemplateRepModeChoice,
} from './templates-model'

const LOAD_TYPES: readonly LoadType[] = ['percentage', 'absolute', 'rpe', 'duration', 'unresolvable']
const REP_MODES: readonly TemplateRepModeChoice[] = ['reps', 'amrap', 'minutes', 'seconds', 'distance']

export function createEmptyTemplateExercise(): TemplateExerciseWithPlan {
  return {
    name: '',
    sets: 3,
    reps: 5,
    load_type: 'percentage',
    load_value: 0.8,
    rpe_target: null,
    notes: '',
    coach_notes: '',
    rep_unit: 'reps',
  }
}

export function createEmptyTemplateSubstitute(): TemplateExerciseAlternative {
  return {
    name: '',
    sets: 3,
    reps: 5,
    load_type: 'rpe',
    load_value: 8,
    rpe_target: 8,
    notes: '',
    coach_notes: '',
    rep_unit: 'reps',
  }
}

function repModeLabel(mode: TemplateRepModeChoice): string {
  switch (mode) {
    case 'amrap':
      return t('templates.repModeAmrap')
    case 'minutes':
      return t('templates.repModeMinutes')
    case 'seconds':
      return t('templates.repModeSeconds')
    default:
      return t('templates.repModeReps')
  }
}

export function TemplateExerciseEditor({
  exercise,
  onChange,
  onRemove,
  allowAlternatives = true,
  testIDPrefix = 'template-exercise',
}: {
  exercise: TemplateExerciseWithPlan
  onChange: (exercise: TemplateExerciseWithPlan) => void
  onRemove: () => void
  allowAlternatives?: boolean
  testIDPrefix?: string
}) {
  const colors = useThemeColors()
  const [numericDrafts, setNumericDrafts] = useState<Partial<Record<'sets' | 'reps' | 'load_value' | 'rpe_target', string>>>({})
  const repChoice = templateExerciseRepMode(exercise)
  const alternatives = exercise.alternatives ?? []
  const [coachNoteOpen, setCoachNoteOpen] = useState(() => Boolean(coachNoteText(exercise.coach_notes)))
  const [optionsOpen, setOptionsOpen] = useState(() => repChoice !== 'reps')
  const showCoachNote = coachNoteOpen || Boolean(coachNoteText(exercise.coach_notes))
  const showOptions = optionsOpen || repChoice !== 'reps'
  const showSubstitutions = allowAlternatives && alternatives.length > 0
  const hasCollapsedTriggers = !showCoachNote || (allowAlternatives && !showSubstitutions) || !showOptions

  const setsValue = numericDrafts.sets ?? String(exercise.sets ?? 1)
  const rawReps = repChoice === 'amrap' ? null : exercise.reps ?? exercise.duration_minutes ?? null
  const repsValue = repChoice === 'amrap' ? '' : (numericDrafts.reps ?? (repChoice === 'distance' ? (exercise.distance_km != null ? String(exercise.distance_km) : '') : (rawReps != null ? String(rawReps) : '')))
  const loadValue = numericDrafts.load_value ?? (exercise.load_value != null ? String(exercise.load_value) : '')
  const rpeValue = numericDrafts.rpe_target ?? (exercise.rpe_target != null ? String(exercise.rpe_target) : '')

  const emit = (patch: Partial<TemplateExerciseWithPlan>) => {
    onChange({ ...exercise, ...patch })
  }

  const updateNumeric = (field: 'sets' | 'reps' | 'load_value' | 'rpe_target', text: string) => {
    setNumericDrafts(previous => ({ ...previous, [field]: text }))
    if (field === 'sets') {
      emit({ sets: parseNumberInput(text, 1) })
      return
    }
    if (field === 'reps') {
      const parsed = text.trim() ? Number(text) : null
      emit(repChoice === 'distance' ? { distance_km: parsed != null && Number.isFinite(parsed) ? parsed : null, reps: parsed != null && Number.isFinite(parsed) ? parsed : null, load_type: 'distance' } : { reps: parsed != null && Number.isFinite(parsed) ? parsed : null })
      return
    }
    if (field === 'load_value') {
      const parsed = text.trim() ? Number(text) : null
      emit({ load_value: parsed != null && Number.isFinite(parsed) ? parsed : null })
      return
    }
    const parsed = text.trim() ? Number(text) : null
    emit({ rpe_target: parsed != null && Number.isFinite(parsed) ? clampRpe(parsed) : null })
  }

  const updateRepMode = (mode: TemplateRepModeChoice) => {
    if (mode === 'amrap') {
      setNumericDrafts(previous => ({ ...previous, reps: '' }))
      emit({ rep_mode: 'amrap', rep_unit: 'reps', reps: null })
      return
    }
    setNumericDrafts(previous => {
      const next = { ...previous }
      delete next.reps
      return next
    })
    emit({
      rep_mode: undefined,
      rep_unit: mode === 'minutes' || mode === 'seconds' ? mode : 'reps',
      ...(mode === 'distance' ? { load_type: 'distance' } : {}),
    })
  }

  const updateAlternatives = (nextAlternatives: TemplateExerciseAlternative[]) => {
    const next: TemplateExerciseWithPlan = { ...exercise }
    if (nextAlternatives.length > 0) next.alternatives = nextAlternatives
    else delete next.alternatives
    onChange(next)
  }

  return (
    <View
      style={[
        cardStyle(colors),
        styles.exerciseCard,
        !allowAlternatives && { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle },
      ]}
      testID={`${testIDPrefix}-row`}
    >
      <TextField
        label={t('templates.exerciseNameLabel')}
        value={exercise.name ?? ''}
        onChange={value => emit({ name: value })}
        testID={`${testIDPrefix}-name`}
      />
      <View style={styles.row}>
        <View style={styles.halfField}>
          <NumericField
            label={t('templates.setsLabel')}
            value={setsValue}
            onChange={value => updateNumeric('sets', value.replace(/[^\d]/g, ''))}
            testID={`${testIDPrefix}-sets`}
          />
        </View>
        <View style={styles.halfField}>
          <NumericField
            label={t('templates.repsLabel')}
            value={repsValue}
            onChange={value => updateNumeric('reps', value.replace(/[^\d.]/g, ''))}
            disabled={repChoice === 'amrap'}
            placeholder={repChoice === 'amrap' ? 'AMRAP' : undefined}
            testID={`${testIDPrefix}-reps`}
          />
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.halfField}>
          <NumericField
            label={t('templates.loadValueLabel')}
            value={loadValue}
            onChange={value => updateNumeric('load_value', value.replace(/[^\d.]/g, ''))}
            testID={`${testIDPrefix}-load`}
          />
        </View>
        <View style={styles.halfField}>
          <NumericField
            label={t('templates.rpeTargetLabel')}
            value={rpeValue}
            onChange={value => updateNumeric('rpe_target', value.replace(/[^\d.]/g, ''))}
            testID={`${testIDPrefix}-rpe`}
          />
        </View>
      </View>
      <View style={styles.chips}>
        {LOAD_TYPES.map(type => {
          const active = exercise.load_type === type
          return (
            <Pressable
              key={type}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              testID={`${testIDPrefix}-loadtype-${type}`}
              onPress={() => emit({ load_type: type })}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: active ? colors.accent : colors.bgBase,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.onAccent : colors.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}
              >
                {t(`templates.loadType.${type}` as const)}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <TextField
        label={t('templates.notesLabel')}
        value={exercise.notes ?? ''}
        onChange={value => emit({ notes: value })}
        testID={`${testIDPrefix}-notes`}
        multiline
        numberOfLines={2}
      />

      {showCoachNote ? (
        <TextField
          label={t('templates.coachNotesLabel')}
          value={exercise.coach_notes ?? ''}
          onChange={value => emit({ coach_notes: value })}
          placeholder={t('templates.coachNotesPlaceholder')}
          testID={`${testIDPrefix}-coach-notes`}
          multiline
          numberOfLines={2}
        />
      ) : null}

      {showOptions ? (
        <View style={styles.optionsBlock} testID={`${testIDPrefix}-options`}>
          <View style={styles.chipGroup}>
            <FieldLabel label={t('templates.repModeLabel')} />
            <View style={styles.chips}>
              {REP_MODES.map(mode => {
                const active = repChoice === mode
                return (
                  <Pressable
                    key={mode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`${testIDPrefix}-repmode-${mode}`}
                    onPress={() => updateRepMode(mode)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accent : colors.bgBase,
                        borderColor: colors.borderSubtle,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? colors.onAccent : colors.textSecondary,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {repModeLabel(mode)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
          <TextField
            label={t('templates.glossaryIdLabel')}
            value={exercise.glossary_id ?? ''}
            onChange={value => emit({ glossary_id: value.trim() ? value : undefined })}
            placeholder={t('templates.glossaryIdPlaceholder')}
            testID={`${testIDPrefix}-glossary-id`}
          />
        </View>
      ) : null}

      {showSubstitutions ? (
        <View
          style={[styles.substitutionsBlock, { borderColor: colors.borderSubtle }]}
          testID={`${testIDPrefix}-substitutions`}
        >
          <View style={styles.substitutionsHeader}>
            <View style={styles.substitutionsTitleRow}>
              <FieldLabel label={t('templates.substitutionsHeading')} />
              <Badge
                label={
                  alternatives.length === 1
                    ? t('templates.substitutionBadge', { count: 1 })
                    : t('templates.substitutionsBadge', { count: alternatives.length })
                }
                tone="accent"
              />
            </View>
            <ActionButton
              label={t('templates.addSubstitution')}
              testID={`${testIDPrefix}-add-sub`}
              onPress={() => updateAlternatives([...alternatives, createEmptyTemplateSubstitute()])}
            />
          </View>
          {alternatives.map((substitute, subIndex) => (
            <TemplateExerciseEditor
              key={`${testIDPrefix}-sub-${subIndex}`}
              exercise={substitute}
              allowAlternatives={false}
              testIDPrefix={`${testIDPrefix}-sub-${subIndex}`}
              onChange={updated =>
                updateAlternatives(alternatives.map((item, position) => (position === subIndex ? updated : item)))
              }
              onRemove={() =>
                updateAlternatives(alternatives.filter((_, position) => position !== subIndex))
              }
            />
          ))}
        </View>
      ) : null}

      {hasCollapsedTriggers ? (
        <View style={styles.optionalTriggers} testID={`${testIDPrefix}-optional-triggers`}>
          {!showCoachNote ? (
            <Pressable
              accessibilityRole="button"
              testID={`${testIDPrefix}-add-coach-note`}
              onPress={() => setCoachNoteOpen(true)}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgBase,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                {t('templates.addCoachNote')}
              </Text>
            </Pressable>
          ) : null}
          {allowAlternatives && !showSubstitutions ? (
            <Pressable
              accessibilityRole="button"
              testID={`${testIDPrefix}-add-sub`}
              onPress={() => updateAlternatives([createEmptyTemplateSubstitute()])}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgBase,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                {t('templates.addSubstituteShort')}
              </Text>
            </Pressable>
          ) : null}
          {!showOptions ? (
            <Pressable
              accessibilityRole="button"
              testID={`${testIDPrefix}-add-options`}
              onPress={() => setOptionsOpen(true)}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgBase,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                {t('templates.addExerciseOptions')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.exerciseActions}>
        <Badge label={exercise.load_type} tone="neutral" />
        <ActionButton label={t('common.remove')} testID={`${testIDPrefix}-remove`} destructive onPress={onRemove} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  exerciseCard: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  halfField: {
    flex: 1,
  },
  chipGroup: {
    gap: 6,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    minHeight: 32,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionsBlock: {
    gap: 8,
  },
  optionalTriggers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  optionalChip: {
    minHeight: 30,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionalChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  substitutionsBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 8,
  },
  substitutionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  substitutionsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  exerciseActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
})
