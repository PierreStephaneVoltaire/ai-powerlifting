import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useWeightUnit } from '@/domains/settings'
import { ActionButton, Badge, FieldLabel, NumericField, TextField } from '@/domains/templates/templates-ui'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import {
  DESIGNER_LOAD_TYPES,
  DESIGNER_REP_MODES,
  createEmptyDesignerSubstitute,
  formatDesignerPrescription,
  plannedExerciseRepMode,
  shouldAutoExpandLoadOptions,
  trimmedPlanText,
  type DesignerRepModeChoice,
  type PlannedExerciseAlternative,
  type PlannedExerciseWithPlan,
} from './session-plan-model'
import { DesignerInput } from './ui'

function repModeLabel(mode: DesignerRepModeChoice): string {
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

export interface PlannedExerciseEditorProps {
  exercise: PlannedExerciseWithPlan
  onChange: (exercise: PlannedExerciseWithPlan) => void
  onRemove: () => void
  onMoveUp?: () => void
  onMoveDown?: () => void
  canMoveUp?: boolean
  canMoveDown?: boolean
  allowAlternatives?: boolean
  editableName?: boolean
  testIDPrefix: string
}

export function PlannedExerciseEditor({
  exercise,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
  allowAlternatives = true,
  editableName = false,
  testIDPrefix,
}: PlannedExerciseEditorProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const [numericDrafts, setNumericDrafts] = useState<
    Partial<Record<'sets' | 'reps' | 'reps_max' | 'kg' | 'rpe_target' | 'load_value', string>>
  >({})
  const repChoice = plannedExerciseRepMode(exercise)
  const alternatives = exercise.alternatives ?? []
  const [notesOpen, setNotesOpen] = useState(() => Boolean(trimmedPlanText(exercise.notes)))
  const [coachNoteOpen, setCoachNoteOpen] = useState(() => Boolean(trimmedPlanText(exercise.coach_notes)))
  const [optionsOpen, setOptionsOpen] = useState(() => shouldAutoExpandLoadOptions(exercise))

  const showNotes = notesOpen || Boolean(trimmedPlanText(exercise.notes))
  const showCoachNote = coachNoteOpen || Boolean(trimmedPlanText(exercise.coach_notes))
  const showOptions = optionsOpen || shouldAutoExpandLoadOptions(exercise)
  const showSubstitutions = allowAlternatives && alternatives.length > 0
  const hasCollapsedTriggers =
    !showNotes || !showCoachNote || (allowAlternatives && !showSubstitutions) || !showOptions

  const setsValue = numericDrafts.sets ?? String(exercise.sets ?? 0)
  const rawReps = repChoice === 'amrap' ? null : (exercise.reps ?? exercise.duration_minutes ?? null)
  const repsValue = repChoice === 'amrap' ? '' : (numericDrafts.reps ?? (repChoice === 'distance' ? (exercise.distance_km != null ? String(exercise.distance_km) : '') : (rawReps != null ? String(rawReps) : '')))
  const repsMaxValue =
    repChoice === 'amrap'
      ? ''
      : (numericDrafts.reps_max ?? (exercise.reps_max != null ? String(exercise.reps_max) : ''))
  const kgValue = numericDrafts.kg ?? (exercise.kg != null ? String(exercise.kg) : '')
  const rpeValue = numericDrafts.rpe_target ?? (exercise.rpe_target != null ? String(exercise.rpe_target) : '')
  const loadValue = numericDrafts.load_value ?? (exercise.load_value != null ? String(exercise.load_value) : '')

  const emit = (patch: Partial<PlannedExerciseWithPlan>) => {
    const next: PlannedExerciseWithPlan = { ...exercise, ...patch }
    if (next.reps_max == null) delete next.reps_max
    onChange(next)
  }

  const updateNumeric = (
    field: 'sets' | 'reps' | 'reps_max' | 'kg' | 'rpe_target' | 'load_value',
    text: string,
  ) => {
    setNumericDrafts(previous => ({ ...previous, [field]: text }))
    if (field === 'sets') {
      const parsed = text.trim() ? Number(text) : 0
      emit({ sets: Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0 })
      return
    }
    if (field === 'reps') {
      const parsed = text.trim() ? Number(text) : null
      emit(repChoice === 'distance' ? { distance_km: parsed != null && Number.isFinite(parsed) ? parsed : null, reps: parsed != null && Number.isFinite(parsed) ? parsed : null, load_source: 'distance', load_type: 'distance' } : { reps: parsed != null && Number.isFinite(parsed) ? parsed : null })
      return
    }
    if (field === 'reps_max') {
      const parsed = text.trim() ? Number(text) : null
      emit({ reps_max: parsed != null && Number.isFinite(parsed) ? parsed : null })
      return
    }
    if (field === 'kg') {
      const parsed = text.trim() ? Number(text) : null
      emit({ kg: parsed != null && Number.isFinite(parsed) ? parsed : null })
      return
    }
    if (field === 'load_value') {
      const parsed = text.trim() ? Number(text) : null
      emit({ load_value: parsed != null && Number.isFinite(parsed) ? parsed : null })
      return
    }
    const parsed = text.trim() ? Number(text) : null
    emit({ rpe_target: parsed != null && Number.isFinite(parsed) ? parsed : null })
  }

  const updateRepMode = (mode: DesignerRepModeChoice) => {
    if (mode === 'amrap') {
      setNumericDrafts(previous => ({ ...previous, reps: '', reps_max: '' }))
      emit({ rep_mode: 'amrap', rep_unit: 'reps', reps: null, reps_max: null })
      return
    }
    setNumericDrafts(previous => {
      const next = { ...previous }
      delete next.reps
      delete next.reps_max
      return next
    })
    emit({
      rep_mode: undefined,
      rep_unit: mode === 'minutes' || mode === 'seconds' ? mode : 'reps',
      ...(mode === 'distance' ? { load_source: 'distance', load_type: 'distance' } : {}),
    })
  }

  const updateAlternatives = (nextAlternatives: PlannedExerciseAlternative[]) => {
    const next: PlannedExerciseWithPlan = { ...exercise }
    if (nextAlternatives.length > 0) next.alternatives = nextAlternatives
    else delete next.alternatives
    onChange(next)
  }

  return (
    <View
      testID={testIDPrefix}
      style={[
        styles.exerciseCard,
        {
          borderColor: colors.borderSubtle,
          backgroundColor: allowAlternatives ? colors.bgElevated : colors.bgBase,
        },
      ]}
    >
      {editableName ? (
        <TextField
          label={t('templates.exerciseNameLabel')}
          value={exercise.name ?? ''}
          onChange={value => emit({ name: value })}
          testID={`${testIDPrefix}-name`}
        />
      ) : (
        <View style={styles.exerciseHead}>
          <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
            {exercise.name}
          </Text>
          <View style={styles.exerciseActions}>
            {onMoveUp ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('designer.sessions.moveUp')}
                testID={`${testIDPrefix}-up`}
                disabled={!canMoveUp}
                onPress={onMoveUp}
                style={({ pressed }) => [
                  styles.iconButton,
                  { borderColor: colors.borderSubtle, opacity: !canMoveUp ? 0.4 : pressed ? 0.85 : 1 },
                ]}
              >
                <AppIcon ios="chevron.up" android="arrow_upward" size={14} color={colors.textPrimary} />
              </Pressable>
            ) : null}
            {onMoveDown ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('designer.sessions.moveDown')}
                testID={`${testIDPrefix}-down`}
                disabled={!canMoveDown}
                onPress={onMoveDown}
                style={({ pressed }) => [
                  styles.iconButton,
                  { borderColor: colors.borderSubtle, opacity: !canMoveDown ? 0.4 : pressed ? 0.85 : 1 },
                ]}
              >
                <AppIcon ios="chevron.down" android="arrow_downward" size={14} color={colors.textPrimary} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('designer.sessions.removeExercise')}
              testID={`${testIDPrefix}-remove`}
              onPress={onRemove}
              style={({ pressed }) => [
                styles.iconButton,
                { borderColor: colors.destructive, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <AppIcon ios="xmark" android="close" size={14} color={colors.destructive} />
            </Pressable>
          </View>
        </View>
      )}

      <View style={styles.fieldRow}>
        <DesignerInput
          label={t('designer.fields.sets')}
          value={setsValue}
          onValueChange={value => updateNumeric('sets', value.replace(/[^\d]/g, ''))}
          keyboardType="number-pad"
          containerStyle={styles.fieldSmall}
          testID={`${testIDPrefix}-sets`}
        />
        <DesignerInput
          label={t('designer.fields.reps')}
          value={repsValue}
          onValueChange={value => updateNumeric('reps', value.replace(/[^\d.]/g, ''))}
          editable={repChoice !== 'amrap'}
          placeholder={repChoice === 'amrap' ? 'AMRAP' : undefined}
          keyboardType="number-pad"
          containerStyle={styles.fieldSmall}
          testID={`${testIDPrefix}-reps`}
        />
        <DesignerInput
          label={t('designer.fields.repsMax')}
          value={repsMaxValue}
          onValueChange={value => updateNumeric('reps_max', value.replace(/[^\d.]/g, ''))}
          editable={repChoice !== 'amrap'}
          keyboardType="number-pad"
          containerStyle={styles.fieldSmall}
          testID={`${testIDPrefix}-reps-max`}
        />
      </View>

      <View style={styles.fieldRow}>
        <DesignerInput
          label={t('designer.fields.kg')}
          value={kgValue}
          onValueChange={value => updateNumeric('kg', value.replace(/[^\d.]/g, ''))}
          keyboardType="decimal-pad"
          containerStyle={styles.fieldSmall}
          testID={`${testIDPrefix}-kg`}
        />
        <DesignerInput
          label={t('designer.fields.rpeTarget')}
          value={rpeValue}
          onValueChange={value => updateNumeric('rpe_target', value.replace(/[^\d.]/g, ''))}
          keyboardType="decimal-pad"
          containerStyle={styles.fieldSmall}
          testID={`${testIDPrefix}-rpe`}
        />
      </View>

      <Text style={[styles.prescription, { color: colors.textSecondary }, tabularNums]}>
        {formatDesignerPrescription(exercise, unit)}
      </Text>

      {showNotes ? (
        <TextField
          label={t('designer.fields.notes')}
          value={exercise.notes ?? ''}
          onChange={value => emit({ notes: value })}
          placeholder={t('designer.sessions.notesPlaceholder')}
          testID={`${testIDPrefix}-notes`}
          multiline
          numberOfLines={2}
        />
      ) : null}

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
            <FieldLabel label={t('designer.sessions.loadTypeLabel')} />
            <View style={styles.chips}>
              {DESIGNER_LOAD_TYPES.map(type => {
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
                        backgroundColor: active ? colors.accent : colors.bgSurface,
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
          </View>
          <NumericField
            label={t('templates.loadValueLabel')}
            value={loadValue}
            onChange={value => updateNumeric('load_value', value.replace(/[^\d.]/g, ''))}
            testID={`${testIDPrefix}-load-value`}
          />
          <View style={styles.chipGroup}>
            <FieldLabel label={t('templates.repModeLabel')} />
            <View style={styles.chips}>
              {DESIGNER_REP_MODES.map(mode => {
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
                        backgroundColor: active ? colors.accent : colors.bgSurface,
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
              onPress={() => updateAlternatives([...alternatives, createEmptyDesignerSubstitute()])}
            />
          </View>
          {alternatives.map((substitute, subIndex) => (
            <PlannedExerciseEditor
              key={`${testIDPrefix}-sub-${substitute.id ?? subIndex}`}
              exercise={substitute}
              allowAlternatives={false}
              editableName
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
          {!showNotes ? (
            <Pressable
              accessibilityRole="button"
              testID={`${testIDPrefix}-add-notes`}
              onPress={() => setNotesOpen(true)}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgSurface,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                {t('designer.sessions.addNotes')}
              </Text>
            </Pressable>
          ) : null}
          {!showCoachNote ? (
            <Pressable
              accessibilityRole="button"
              testID={`${testIDPrefix}-add-coach-note`}
              onPress={() => setCoachNoteOpen(true)}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgSurface,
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
              onPress={() => updateAlternatives([createEmptyDesignerSubstitute()])}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgSurface,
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
                  backgroundColor: colors.bgSurface,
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

      {editableName ? (
        <View style={styles.substituteFooter}>
          {exercise.load_type ? <Badge label={exercise.load_type} tone="neutral" /> : <View />}
          <ActionButton label={t('common.remove')} testID={`${testIDPrefix}-remove`} destructive onPress={onRemove} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  exerciseCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  exerciseName: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  exerciseActions: {
    flexDirection: 'row',
    gap: 6,
  },
  iconButton: {
    width: 32,
    height: 32,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  fieldSmall: {
    minWidth: 64,
    flexGrow: 1,
  },
  prescription: {
    fontSize: 13,
  },
  optionsBlock: {
    gap: 8,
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
  substituteFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
})
