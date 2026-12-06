import type { GlossaryExercise, Phase, PlannedExercise, Session } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { fetchDesignerGlossary } from './api'
import { dayName, formatIsoDate, isValidIsoDate, weekDates } from './dates'
import { DesignerBanner, DesignerButton, DesignerInput } from './ui'

export interface PlannedDraft extends PlannedExercise {
  key: string
}

let draftCounter = 0

function nextDraftKey(): string {
  draftCounter += 1
  return `planned-${Date.now()}-${draftCounter}`
}

function toDraft(exercise: PlannedExercise): PlannedDraft {
  return { ...exercise, key: nextDraftKey() }
}

function stripDraft(exercises: PlannedDraft[]): PlannedExercise[] {
  return exercises.map(({ key: _key, ...rest }) => rest)
}

function formatPrescription(exercise: PlannedExercise): string {
  const sets = exercise.sets
  const unit = exercise.rep_unit === 'minutes' ? 'min' : exercise.rep_unit === 'seconds' ? 'sec' : ''
  const reps = exercise.rep_mode === 'amrap'
    ? 'AMRAP'
    : exercise.reps != null && exercise.reps_max != null && exercise.reps_max > exercise.reps
      ? `${exercise.reps}-${exercise.reps_max}${unit ? ` ${unit}` : ''}`
      : exercise.reps != null
        ? `${exercise.reps}${unit ? ` ${unit}` : ''}`
        : ''
  const load = exercise.load_source === 'rpe'
    ? `@RPE ${exercise.rpe_target ?? '-'}`
    : exercise.kg != null
      ? `@${exercise.kg} kg`
      : exercise.load_source === 'duration'
        ? ''
        : ''
  return `${sets} x ${reps}${load ? ` ${load}` : ''}`.trim()
}

function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction
  if (index < 0 || target < 0 || target >= items.length) return items
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

interface SessionEditorModalProps {
  editing: Session | null
  editingIndex: number
  week: number
  phase: Phase | null
  weekStart: string
  programStart: string | undefined
  onClose: () => void
  onSaved: () => void
  save: (input: {
    date: string
    day: string
    exercises: PlannedExercise[]
    rescheduleFrom?: { date: string; day: string }
  }) => Promise<boolean>
  remove: (index: number, sessionId: string | undefined) => Promise<boolean>
}

export function SessionEditorModal({
  editing,
  editingIndex,
  week,
  phase,
  weekStart,
  programStart,
  onClose,
  onSaved,
  save,
  remove,
}: SessionEditorModalProps) {
  const colors = useThemeColors()
  const [date, setDate] = useState(() => editing?.date ?? weekDates(weekStart)[0] ?? formatIsoDate(new Date()))
  const [exercises, setExercises] = useState<PlannedDraft[]>(() => (editing?.planned_exercises ?? []).map(toDraft))
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<StringKey | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await fetchDesignerGlossary()
        if (active) setGlossary(result)
      } catch {
        if (active) setGlossary([])
      }
    })()
    return () => { active = false }
  }, [])

  const weekDayOptions = useMemo(() => weekDates(weekStart), [weekStart])
  const suggestions = useMemo(() => {
    const query = search.trim().toLowerCase()
    const source = query
      ? glossary.filter(exercise => exercise.name.toLowerCase().includes(query))
      : glossary
    return source.slice(0, 8)
  }, [glossary, search])

  const addExercise = useCallback((name: string, glossaryId?: string) => {
    setExercises(previous => [...previous, {
      key: nextDraftKey(),
      name,
      sets: 3,
      reps: 5,
      kg: null,
      ...(glossaryId ? { glossary_id: glossaryId } : {}),
    }])
    setSearch('')
  }, [])

  const patchExercise = useCallback((key: string, patch: Partial<PlannedExercise>) => {
    setExercises(previous => previous.map(item => {
      if (item.key !== key) return item
      const next = { ...item, ...patch }
      if (next.reps_max == null) delete next.reps_max
      return next
    }))
  }, [])

  async function handleSave() {
    if (!isValidIsoDate(date)) {
      setError('designer.sessions.invalidDate')
      return
    }
    if (programStart && date < programStart) {
      setError('designer.sessions.beforeProgramStart')
      return
    }
    setPending(true)
    setError(null)
    const rescheduleFrom = editing && editing.date !== date
      ? { date: editing.date, day: editing.day }
      : undefined
    const saved = await save({
      date,
      day: dayName(date),
      exercises: stripDraft(exercises),
      ...(rescheduleFrom ? { rescheduleFrom } : {}),
    })
    setPending(false)
    if (saved) onSaved()
  }

  async function handleDelete() {
    if (!editing || editingIndex < 0) return
    setRemoving(true)
    const deleted = await remove(editingIndex, editing.id)
    setRemoving(false)
    if (deleted) {
      setConfirmDelete(false)
      onSaved()
    }
  }

  const inferredDay = isValidIsoDate(date) ? dayName(date) : ''

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View testID="designer-session-editor" style={[styles.sheet, { backgroundColor: colors.bgSurface }]}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {editing ? t('designer.sessions.editTitle') : t('designer.sessions.planTitle')}
          </Text>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('designer.fields.date')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {weekDayOptions.map(option => (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  testID={`designer-session-date-${option}`}
                  onPress={() => { setDate(option) }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: date === option ? colors.accent : colors.bgElevated,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: date === option ? colors.onAccent : colors.textPrimary }]}>
                    {`${dayName(option).slice(0, 3)} ${option.slice(5)}`}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <DesignerInput
              label={t('designer.fields.date')}
              value={date}
              onValueChange={setDate}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              keyboardType="numbers-and-punctuation"
              testID="designer-session-date-input"
            />
            <View style={styles.tagRow}>
              <View style={[styles.tag, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                <Text style={[styles.tagText, { color: colors.textSecondary }, tabularNums]}>{`W${week}`}</Text>
              </View>
              {inferredDay ? (
                <View style={[styles.tag, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                  <Text style={[styles.tagText, { color: colors.textSecondary }]}>{inferredDay}</Text>
                </View>
              ) : null}
              <View style={[styles.tag, { backgroundColor: colors.accentBlueDim, borderColor: colors.accent }]}>
                <Text style={[styles.tagText, { color: colors.accent }]}>{phase?.name ?? t('designer.sessions.unscheduled')}</Text>
              </View>
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{t('designer.sessions.plannedExercises')}</Text>
            {exercises.length === 0 ? (
              <Text style={[styles.help, { color: colors.textMuted }]}>{t('designer.sessions.noExercises')}</Text>
            ) : (
              <View style={styles.exerciseList}>
                {exercises.map((exercise, index) => (
                  <View
                    key={exercise.key}
                    testID={`designer-session-exercise-${index}`}
                    style={[styles.exerciseCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                  >
                    <View style={styles.exerciseHead}>
                      <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {exercise.name}
                      </Text>
                      <View style={styles.exerciseActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('designer.sessions.moveUp')}
                          testID={`designer-session-exercise-up-${index}`}
                          disabled={index === 0}
                          onPress={() => { setExercises(previous => moveItem(previous, index, -1)) }}
                          style={({ pressed }) => [styles.iconButton, { borderColor: colors.borderSubtle, opacity: index === 0 ? 0.4 : pressed ? 0.85 : 1 }]}
                        >
                          <Text style={[styles.iconButtonText, { color: colors.textPrimary }]}>↑</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('designer.sessions.moveDown')}
                          testID={`designer-session-exercise-down-${index}`}
                          disabled={index === exercises.length - 1}
                          onPress={() => { setExercises(previous => moveItem(previous, index, 1)) }}
                          style={({ pressed }) => [styles.iconButton, { borderColor: colors.borderSubtle, opacity: index === exercises.length - 1 ? 0.4 : pressed ? 0.85 : 1 }]}
                        >
                          <Text style={[styles.iconButtonText, { color: colors.textPrimary }]}>↓</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('designer.sessions.removeExercise')}
                          testID={`designer-session-exercise-remove-${index}`}
                          onPress={() => { setExercises(previous => previous.filter(item => item.key !== exercise.key)) }}
                          style={({ pressed }) => [styles.iconButton, { borderColor: colors.destructive, opacity: pressed ? 0.85 : 1 }]}
                        >
                          <Text style={[styles.iconButtonText, { color: colors.destructive }]}>✕</Text>
                        </Pressable>
                      </View>
                    </View>
                    <View style={styles.fieldRow}>
                      <DesignerInput
                        label={t('designer.fields.sets')}
                        value={String(exercise.sets)}
                        onValueChange={value => patchExercise(exercise.key, { sets: Number(value) || 0 })}
                        keyboardType="number-pad"
                        containerStyle={styles.fieldSmall}
                        testID={`designer-session-exercise-sets-${index}`}
                      />
                      <DesignerInput
                        label={t('designer.fields.reps')}
                        value={exercise.reps != null ? String(exercise.reps) : ''}
                        onValueChange={value => patchExercise(exercise.key, { reps: value === '' ? null : Number(value) })}
                        keyboardType="number-pad"
                        containerStyle={styles.fieldSmall}
                        testID={`designer-session-exercise-reps-${index}`}
                      />
                      <DesignerInput
                        label={t('designer.fields.repsMax')}
                        value={exercise.reps_max != null ? String(exercise.reps_max) : ''}
                        onValueChange={value => patchExercise(exercise.key, { reps_max: value === '' ? null : Number(value) })}
                        keyboardType="number-pad"
                        containerStyle={styles.fieldSmall}
                        testID={`designer-session-exercise-reps-max-${index}`}
                      />
                      <DesignerInput
                        label={t('designer.fields.kg')}
                        value={exercise.kg != null ? String(exercise.kg) : ''}
                        onValueChange={value => patchExercise(exercise.key, { kg: value === '' ? null : Number(value) })}
                        keyboardType="decimal-pad"
                        containerStyle={styles.fieldSmall}
                        testID={`designer-session-exercise-kg-${index}`}
                      />
                      <DesignerInput
                        label={t('designer.fields.rpeTarget')}
                        value={exercise.rpe_target != null ? String(exercise.rpe_target) : ''}
                        onValueChange={value => patchExercise(exercise.key, { rpe_target: value === '' ? null : Number(value) })}
                        keyboardType="decimal-pad"
                        containerStyle={styles.fieldSmall}
                        testID={`designer-session-exercise-rpe-${index}`}
                      />
                    </View>
                    <Text style={[styles.prescription, { color: colors.textSecondary }, tabularNums]}>
                      {formatPrescription(exercise)}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{t('designer.sessions.addExercise')}</Text>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t('designer.sessions.searchPlaceholder')}
              placeholderTextColor={colors.textMuted}
              testID="designer-session-exercise-search"
              style={[
                styles.search,
                tabularNums,
                { color: colors.textPrimary, backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
              ]}
            />
            {search.trim() && suggestions.length === 0 ? (
              <Pressable
                accessibilityRole="button"
                testID="designer-session-exercise-custom"
                onPress={() => { addExercise(search.trim()) }}
                style={({ pressed }) => [styles.suggestion, { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={[styles.suggestionText, { color: colors.accent }]}>{`${t('designer.sessions.addCustom')}: ${search.trim()}`}</Text>
              </Pressable>
            ) : null}
            {suggestions.map(exercise => (
              <Pressable
                key={exercise.id}
                accessibilityRole="button"
                testID={`designer-session-exercise-suggestion-${exercise.id}`}
                onPress={() => { addExercise(exercise.name, exercise.id) }}
                style={({ pressed }) => [styles.suggestion, { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={[styles.suggestionText, { color: colors.textPrimary }]} numberOfLines={1}>
                  {exercise.name}
                </Text>
              </Pressable>
            ))}
            {error ? <DesignerBanner tone="danger" title={t(error)} testID="designer-session-editor-error" /> : null}
            {confirmDelete ? (
              <DesignerBanner
                tone="danger"
                title={t('sessions.deleteSessionTitle')}
                message={t('sessions.deleteSessionMessage')}
                testID="designer-session-delete-confirm"
              />
            ) : null}
          </ScrollView>
          <View style={styles.actions}>
            {editing ? (
              <DesignerButton
                label={confirmDelete ? t('common.yesDelete') : t('designer.sessions.deleteSession')}
                variant="danger"
                testID="designer-session-delete"
                busy={removing}
                onPress={() => {
                  if (confirmDelete) {
                    void handleDelete()
                  } else {
                    setConfirmDelete(true)
                  }
                }}
                buttonStyle={styles.deleteButton}
              />
            ) : null}
            <DesignerButton
              label={t('common.cancel')}
              testID="designer-session-cancel"
              disabled={pending || removing}
              onPress={onClose}
              buttonStyle={styles.actionButton}
            />
            <DesignerButton
              label={editing ? t('designer.sessions.updateSession') : t('designer.sessions.createSession')}
              variant="primary"
              testID="designer-session-save"
              busy={pending}
              onPress={() => { void handleSave() }}
              buttonStyle={styles.actionButton}
            />
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    gap: 12,
    maxHeight: '92%',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  body: {
    gap: 12,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 6,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    minHeight: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tag: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: {
    fontSize: 12,
    fontWeight: '600',
  },
  help: {
    fontSize: 13,
    lineHeight: 18,
  },
  exerciseList: {
    gap: 8,
  },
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
  iconButtonText: {
    fontSize: 14,
    fontWeight: '700',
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
  search: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  suggestion: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  suggestionText: {
    fontSize: 14,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  deleteButton: {
    flexGrow: 1,
  },
  actionButton: {
    flexGrow: 1,
    minWidth: 110,
  },
})
