import type { GlossaryExercise, Phase } from '@powerlifting/types'
import * as Crypto from 'expo-crypto'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import { t, type StringKey } from '@/i18n/strings'
import { ActionButton, Badge, FieldLabel, TextField, cardStyle } from '@/domains/templates/templates-ui'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { fetchDesignerGlossary } from './api'
import { dayName, formatIsoDate, isValidIsoDate, weekDates } from './dates'
import { PlannedExerciseEditor } from './planned-exercise-editor'
import {
  createEmptyDayAlternative,
  trimmedPlanText,
  type PlannedExerciseWithPlan,
  type SessionAlternative,
  type SessionWithPlan,
} from './session-plan-model'
import { DesignerBanner, DesignerButton, DesignerInput } from './ui'

export interface PlannedDraft extends PlannedExerciseWithPlan {
  key: string
}

export interface SessionAlternativeDraft {
  key: string
  id: string
  label: string
  coach_notes: string
  planned_exercises: PlannedDraft[]
}

export interface SessionEditorSaveInput {
  date: string
  day: string
  exercises: PlannedExerciseWithPlan[]
  coach_notes: string
  alternatives: SessionAlternative[]
  rescheduleFrom?: { date: string; day: string }
}

let draftCounter = 0

function nextDraftKey(prefix = 'planned'): string {
  draftCounter += 1
  return `${prefix}-${Date.now()}-${draftCounter}`
}

function newDayAlternativeId(): string {
  return `alt-${Crypto.randomUUID()}`
}

function toPlannedDraft(exercise: PlannedExerciseWithPlan): PlannedDraft {
  return {
    ...exercise,
    ...(exercise.alternatives?.length
      ? { alternatives: exercise.alternatives.map(item => ({ ...item })) }
      : {}),
    key: nextDraftKey('planned'),
  }
}

function toAlternativeDraft(alternative: SessionAlternative): SessionAlternativeDraft {
  return {
    key: nextDraftKey('day-alt'),
    id: alternative.id,
    label: alternative.label,
    coach_notes: alternative.coach_notes ?? '',
    planned_exercises: (alternative.planned_exercises ?? []).map(toPlannedDraft),
  }
}

function stripPlannedDrafts(exercises: PlannedDraft[]): PlannedExerciseWithPlan[] {
  return exercises.map(({ key: _key, ...rest }) => rest)
}

function stripAlternativeDrafts(alternatives: SessionAlternativeDraft[]): SessionAlternative[] {
  return alternatives.map(alternative => ({
    id: alternative.id,
    label: alternative.label,
    coach_notes: alternative.coach_notes,
    planned_exercises: stripPlannedDrafts(alternative.planned_exercises),
  }))
}

function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction
  if (index < 0 || target < 0 || target >= items.length) return items
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

export interface SessionEditorFormState {
  date: string
  coachNotes: string
  coachNotesOpen: boolean
  exercises: PlannedDraft[]
  alternatives: SessionAlternativeDraft[]
  openDayAltCoachNotes: Record<string, boolean>
}

export function createInitialSessionEditorState(
  editing: SessionWithPlan | null,
  weekStart: string,
): SessionEditorFormState {
  return {
    date: editing?.date ?? weekDates(weekStart)[0] ?? formatIsoDate(new Date()),
    coachNotes: editing?.coach_notes ?? '',
    coachNotesOpen: Boolean(trimmedPlanText(editing?.coach_notes)),
    exercises: (editing?.planned_exercises ?? []).map(toPlannedDraft),
    alternatives: (editing?.alternatives ?? []).map(toAlternativeDraft),
    openDayAltCoachNotes: {},
  }
}

export interface SessionEditorFormBodyProps {
  state: SessionEditorFormState
  week: number
  phase: Phase | null
  weekStart: string
  glossary: GlossaryExercise[]
  search: string
  altSearches: Record<string, string>
  error: StringKey | null
  confirmDelete: boolean
  onDateChange: (date: string) => void
  onCoachNotesChange: (value: string) => void
  onOpenCoachNotes: () => void
  onExercisesChange: (updater: (previous: PlannedDraft[]) => PlannedDraft[]) => void
  onAlternativesChange: (updater: (previous: SessionAlternativeDraft[]) => SessionAlternativeDraft[]) => void
  onOpenDayAltCoachNotes: (key: string) => void
  onSearchChange: (value: string) => void
  onAltSearchChange: (key: string, value: string) => void
  onAddExercise: (name: string, glossaryId?: string) => void
  onAddDayAltExercise: (altKey: string, name: string, glossaryId?: string) => void
  onAddDayAlternative: () => void
}

export function SessionEditorFormBody({
  state,
  week,
  phase,
  weekStart,
  glossary,
  search,
  altSearches,
  error,
  confirmDelete,
  onDateChange,
  onCoachNotesChange,
  onOpenCoachNotes,
  onExercisesChange,
  onAlternativesChange,
  onOpenDayAltCoachNotes,
  onSearchChange,
  onAltSearchChange,
  onAddExercise,
  onAddDayAltExercise,
  onAddDayAlternative,
}: SessionEditorFormBodyProps) {
  const colors = useThemeColors()
  const weekDayOptions = useMemo(() => weekDates(weekStart), [weekStart])
  const showSessionCoachNotes = state.coachNotesOpen || Boolean(trimmedPlanText(state.coachNotes))
  const inferredDay = isValidIsoDate(state.date) ? dayName(state.date) : ''

  const suggestions = useMemo(() => {
    const query = search.trim().toLowerCase()
    const source = query
      ? glossary.filter(exercise => exercise.name.toLowerCase().includes(query))
      : glossary
    return source.slice(0, query ? 8 : 5)
  }, [glossary, search])

  return (
    <View style={styles.body} testID="designer-session-editor-body">
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('designer.fields.date')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {weekDayOptions.map(option => (
          <Pressable
            key={option}
            accessibilityRole="button"
            testID={`designer-session-date-${option}`}
            onPress={() => onDateChange(option)}
            style={[
              styles.chip,
              {
                backgroundColor: state.date === option ? colors.accent : colors.bgElevated,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <Text style={[styles.chipText, { color: state.date === option ? colors.onAccent : colors.textPrimary }]}>
              {`${dayName(option).slice(0, 3)} ${option.slice(5)}`}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <DesignerInput
        label={t('designer.fields.date')}
        value={state.date}
        onValueChange={onDateChange}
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

      {showSessionCoachNotes ? (
        <TextField
          label={t('templates.sessionCoachNotesLabel')}
          value={state.coachNotes}
          onChange={onCoachNotesChange}
          placeholder={t('templates.sessionCoachNotesPlaceholder')}
          testID="designer-session-coach-notes"
          multiline
          numberOfLines={2}
        />
      ) : null}

      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{t('designer.sessions.plannedExercises')}</Text>
      {state.exercises.length === 0 ? (
        <Text style={[styles.help, { color: colors.textMuted }]}>{t('designer.sessions.noExercises')}</Text>
      ) : (
        <View style={styles.exerciseList}>
          {state.exercises.map((exercise, index) => (
            <PlannedExerciseEditor
              key={exercise.key}
              exercise={exercise}
              testIDPrefix={`designer-session-exercise-${index}`}
              canMoveUp={index > 0}
              canMoveDown={index < state.exercises.length - 1}
              onMoveUp={() => onExercisesChange(previous => moveItem(previous, index, -1))}
              onMoveDown={() => onExercisesChange(previous => moveItem(previous, index, 1))}
              onRemove={() => onExercisesChange(previous => previous.filter(item => item.key !== exercise.key))}
              onChange={updated =>
                onExercisesChange(previous =>
                  previous.map(item => (item.key === exercise.key ? { ...updated, key: exercise.key } : item)),
                )
              }
            />
          ))}
        </View>
      )}

      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{t('designer.sessions.addExercise')}</Text>
      <TextInput
        value={search}
        onChangeText={onSearchChange}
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
          onPress={() => onAddExercise(search.trim())}
          style={({ pressed }) => [
            styles.suggestion,
            { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.suggestionText, { color: colors.accent }]}>{`${t('designer.sessions.addCustom')}: ${search.trim()}`}</Text>
        </Pressable>
      ) : null}
      {suggestions.map(exercise => (
        <Pressable
          key={exercise.id}
          accessibilityRole="button"
          testID={`designer-session-exercise-suggestion-${exercise.id}`}
          onPress={() => onAddExercise(exercise.name, exercise.id)}
          style={({ pressed }) => [
            styles.suggestion,
            { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.suggestionText, { color: colors.textPrimary }]} numberOfLines={1}>
            {exercise.name}
          </Text>
        </Pressable>
      ))}

      {!showSessionCoachNotes || state.alternatives.length === 0 ? (
        <View style={styles.optionalTriggers} testID="designer-session-optional-triggers">
          {!showSessionCoachNotes ? (
            <Pressable
              accessibilityRole="button"
              testID="designer-session-add-coach-notes"
              onPress={onOpenCoachNotes}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgElevated,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                {t('templates.addSessionCoachNote')}
              </Text>
            </Pressable>
          ) : null}
          {state.alternatives.length === 0 ? (
            <Pressable
              accessibilityRole="button"
              testID="designer-session-add-day-alt"
              onPress={onAddDayAlternative}
              style={({ pressed }) => [
                styles.optionalChip,
                {
                  backgroundColor: colors.bgElevated,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                {t('templates.addDayAlternativeShort')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {state.alternatives.length > 0 ? (
        <View
          style={[styles.alternativesSection, { borderColor: colors.borderSubtle }]}
          testID="designer-session-day-alternatives"
        >
          <View style={styles.sectionHeader}>
            <FieldLabel label={t('templates.dayAlternativesHeading')} />
            <ActionButton
              label={t('templates.addDayAlternative')}
              testID="designer-session-add-day-alt"
              onPress={onAddDayAlternative}
            />
          </View>

          {state.alternatives.map((alternative, altIndex) => {
            const showAltCoachNotes =
              Boolean(state.openDayAltCoachNotes[alternative.key]) ||
              Boolean(trimmedPlanText(alternative.coach_notes))
            const altQuery = (altSearches[alternative.key] ?? '').trim().toLowerCase()
            const altSuggestions = altQuery
              ? glossary.filter(exercise => exercise.name.toLowerCase().includes(altQuery)).slice(0, 5)
              : []
            return (
              <View
                key={alternative.key}
                style={[cardStyle(colors), styles.dayAltCard, { backgroundColor: colors.bgBase }]}
                testID={`designer-day-alt-${altIndex}`}
              >
                <View style={styles.sectionHeader}>
                  <Badge
                    label={alternative.label || t('templates.dayAlternativeDefault', { index: altIndex + 1 })}
                    tone="warning"
                  />
                  <ActionButton
                    label={t('common.remove')}
                    testID={`designer-day-alt-remove-${altIndex}`}
                    destructive
                    onPress={() =>
                      onAlternativesChange(previous => previous.filter(item => item.key !== alternative.key))
                    }
                  />
                </View>

                <TextField
                  label={t('templates.dayAlternativeLabel')}
                  value={alternative.label}
                  onChange={value =>
                    onAlternativesChange(previous =>
                      previous.map(item => (item.key === alternative.key ? { ...item, label: value } : item)),
                    )
                  }
                  placeholder={t('templates.dayAlternativeLabelPlaceholder')}
                  testID={`designer-day-alt-label-${altIndex}`}
                />

                {showAltCoachNotes ? (
                  <TextField
                    label={t('templates.sessionCoachNotesLabel')}
                    value={alternative.coach_notes}
                    onChange={value =>
                      onAlternativesChange(previous =>
                        previous.map(item =>
                          item.key === alternative.key ? { ...item, coach_notes: value } : item,
                        ),
                      )
                    }
                    placeholder={t('templates.sessionCoachNotesPlaceholder')}
                    testID={`designer-day-alt-coach-notes-${altIndex}`}
                    multiline
                    numberOfLines={2}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    testID={`designer-day-alt-add-coach-notes-${altIndex}`}
                    onPress={() => onOpenDayAltCoachNotes(alternative.key)}
                    style={({ pressed }) => [
                      styles.optionalChip,
                      styles.optionalChipStandalone,
                      {
                        backgroundColor: colors.bgElevated,
                        borderColor: colors.borderSubtle,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.optionalChipText, { color: colors.accent }]}>
                      {t('templates.addSessionCoachNote')}
                    </Text>
                  </Pressable>
                )}

                <FieldLabel label={t('designer.sessions.plannedExercises')} />
                {alternative.planned_exercises.length === 0 ? (
                  <Text style={[styles.help, { color: colors.textMuted }]}>{t('designer.sessions.noExercises')}</Text>
                ) : (
                  <View style={styles.exerciseList}>
                    {alternative.planned_exercises.map((altExercise, exIndex) => (
                      <PlannedExerciseEditor
                        key={altExercise.key}
                        exercise={altExercise}
                        testIDPrefix={`designer-day-alt-${altIndex}-exercise-${exIndex}`}
                        canMoveUp={exIndex > 0}
                        canMoveDown={exIndex < alternative.planned_exercises.length - 1}
                        onMoveUp={() =>
                          onAlternativesChange(previous =>
                            previous.map(item =>
                              item.key === alternative.key
                                ? { ...item, planned_exercises: moveItem(item.planned_exercises, exIndex, -1) }
                                : item,
                            ),
                          )
                        }
                        onMoveDown={() =>
                          onAlternativesChange(previous =>
                            previous.map(item =>
                              item.key === alternative.key
                                ? { ...item, planned_exercises: moveItem(item.planned_exercises, exIndex, 1) }
                                : item,
                            ),
                          )
                        }
                        onRemove={() =>
                          onAlternativesChange(previous =>
                            previous.map(item =>
                              item.key === alternative.key
                                ? {
                                    ...item,
                                    planned_exercises: item.planned_exercises.filter(
                                      entry => entry.key !== altExercise.key,
                                    ),
                                  }
                                : item,
                            ),
                          )
                        }
                        onChange={updated =>
                          onAlternativesChange(previous =>
                            previous.map(item =>
                              item.key === alternative.key
                                ? {
                                    ...item,
                                    planned_exercises: item.planned_exercises.map(entry =>
                                      entry.key === altExercise.key ? { ...updated, key: altExercise.key } : entry,
                                    ),
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    ))}
                  </View>
                )}

                <TextInput
                  value={altSearches[alternative.key] ?? ''}
                  onChangeText={value => onAltSearchChange(alternative.key, value)}
                  placeholder={t('designer.sessions.searchPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  testID={`designer-day-alt-${altIndex}-exercise-search`}
                  style={[
                    styles.search,
                    tabularNums,
                    { color: colors.textPrimary, backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
                  ]}
                />
                {altQuery && altSuggestions.length === 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    testID={`designer-day-alt-${altIndex}-exercise-custom`}
                    onPress={() => onAddDayAltExercise(alternative.key, (altSearches[alternative.key] ?? '').trim())}
                    style={({ pressed }) => [
                      styles.suggestion,
                      { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={[styles.suggestionText, { color: colors.accent }]}>
                      {`${t('designer.sessions.addCustom')}: ${(altSearches[alternative.key] ?? '').trim()}`}
                    </Text>
                  </Pressable>
                ) : null}
                {altSuggestions.map(exercise => (
                  <Pressable
                    key={`${alternative.key}-${exercise.id}`}
                    accessibilityRole="button"
                    testID={`designer-day-alt-${altIndex}-exercise-suggestion-${exercise.id}`}
                    onPress={() => onAddDayAltExercise(alternative.key, exercise.name, exercise.id)}
                    style={({ pressed }) => [
                      styles.suggestion,
                      { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={[styles.suggestionText, { color: colors.textPrimary }]} numberOfLines={1}>
                      {exercise.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )
          })}
        </View>
      ) : null}

      {error ? <DesignerBanner tone="danger" title={t(error)} testID="designer-session-editor-error" /> : null}
      {confirmDelete ? (
        <DesignerBanner
          tone="danger"
          title={t('sessions.deleteSessionTitle')}
          message={t('sessions.deleteSessionMessage')}
          testID="designer-session-delete-confirm"
        />
      ) : null}
    </View>
  )
}

interface SessionEditorModalProps {
  editing: SessionWithPlan | null
  editingIndex: number
  week: number
  phase: Phase | null
  weekStart: string
  programStart: string | undefined
  onClose: () => void
  onSaved: () => void
  save: (input: SessionEditorSaveInput) => Promise<boolean>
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
  const { height: windowHeight } = useWindowDimensions()
  const [formState, setFormState] = useState<SessionEditorFormState>(() =>
    createInitialSessionEditorState(editing, weekStart),
  )
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])
  const [search, setSearch] = useState('')
  const [altSearches, setAltSearches] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<StringKey | null>(null)
  const savingRef = useRef(false)
  const removingRef = useRef(false)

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

  const addExercise = useCallback((name: string, glossaryId?: string) => {
    setFormState(previous => ({
      ...previous,
      exercises: [
        ...previous.exercises,
        {
          key: nextDraftKey('planned'),
          name,
          sets: 3,
          reps: 5,
          kg: null,
          ...(glossaryId ? { glossary_id: glossaryId } : {}),
        },
      ],
    }))
    setSearch('')
  }, [])

  const addDayAltExercise = useCallback((altKey: string, name: string, glossaryId?: string) => {
    setFormState(previous => ({
      ...previous,
      alternatives: previous.alternatives.map(item =>
        item.key === altKey
          ? {
              ...item,
              planned_exercises: [
                ...item.planned_exercises,
                {
                  key: nextDraftKey('planned'),
                  name,
                  sets: 3,
                  reps: 5,
                  kg: null,
                  ...(glossaryId ? { glossary_id: glossaryId } : {}),
                },
              ],
            }
          : item,
      ),
    }))
    setAltSearches(previous => ({ ...previous, [altKey]: '' }))
  }, [])

  const addDayAlternative = useCallback(() => {
    setFormState(previous => {
      const nextIndex = previous.alternatives.length + 1
      const created = createEmptyDayAlternative(
        newDayAlternativeId(),
        t('templates.dayAlternativeDefault', { index: nextIndex }),
      )
      return {
        ...previous,
        alternatives: [...previous.alternatives, toAlternativeDraft(created)],
      }
    })
  }, [])

  async function handleSave() {
    if (savingRef.current || removingRef.current) return
    if (!isValidIsoDate(formState.date)) {
      setError('designer.sessions.invalidDate')
      return
    }
    if (programStart && formState.date < programStart) {
      setError('designer.sessions.beforeProgramStart')
      return
    }
    savingRef.current = true
    setPending(true)
    setError(null)
    try {
      const rescheduleFrom = editing && editing.date !== formState.date
        ? { date: editing.date, day: editing.day }
        : undefined
      const saved = await save({
        date: formState.date,
        day: dayName(formState.date),
        exercises: stripPlannedDrafts(formState.exercises),
        coach_notes: formState.coachNotes,
        alternatives: stripAlternativeDrafts(formState.alternatives),
        ...(rescheduleFrom ? { rescheduleFrom } : {}),
      })
      if (saved) {
        onSaved()
      } else {
        setError('designer.sessions.saveFailed')
      }
    } finally {
      savingRef.current = false
      setPending(false)
    }
  }

  async function handleDelete() {
    if (!editing || editingIndex < 0 || removingRef.current || savingRef.current) return
    removingRef.current = true
    setRemoving(true)
    setError(null)
    try {
      const deleted = await remove(editingIndex, editing.id)
      if (deleted) {
        setConfirmDelete(false)
        onSaved()
      } else {
        setError('designer.sessions.deleteFailed')
      }
    } finally {
      removingRef.current = false
      setRemoving(false)
    }
  }

  return (
    <BottomSheet
      index={0}
      onClose={onClose}
      snapPoints={['92%']}
      backgroundStyle={{ backgroundColor: colors.bgSurface }}
    >
      <View testID="designer-session-editor" style={[styles.sheet, { backgroundColor: colors.bgSurface }]}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {editing ? t('designer.sessions.editTitle') : t('designer.sessions.planTitle')}
        </Text>
        <ScrollView
          style={[styles.scroll, { maxHeight: Math.max(320, Math.round(windowHeight * 0.68)) }]}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <SessionEditorFormBody
            state={formState}
            week={week}
            phase={phase}
            weekStart={weekStart}
            glossary={glossary}
            search={search}
            altSearches={altSearches}
            error={error}
            confirmDelete={confirmDelete}
            onDateChange={value => setFormState(previous => ({ ...previous, date: value }))}
            onCoachNotesChange={value => setFormState(previous => ({ ...previous, coachNotes: value }))}
            onOpenCoachNotes={() => setFormState(previous => ({ ...previous, coachNotesOpen: true }))}
            onExercisesChange={updater =>
              setFormState(previous => ({ ...previous, exercises: updater(previous.exercises) }))
            }
            onAlternativesChange={updater =>
              setFormState(previous => ({ ...previous, alternatives: updater(previous.alternatives) }))
            }
            onOpenDayAltCoachNotes={key =>
              setFormState(previous => ({
                ...previous,
                openDayAltCoachNotes: { ...previous.openDayAltCoachNotes, [key]: true },
              }))
            }
            onSearchChange={setSearch}
            onAltSearchChange={(key, value) => setAltSearches(previous => ({ ...previous, [key]: value }))}
            onAddExercise={addExercise}
            onAddDayAltExercise={addDayAltExercise}
            onAddDayAlternative={addDayAlternative}
          />
        </ScrollView>
        <View style={styles.actions}>
          {editing ? (
            <DesignerButton
              label={confirmDelete ? t('common.yesDelete') : t('designer.sessions.deleteSession')}
              variant="danger"
              testID="designer-session-delete"
              disabled={pending}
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
            disabled={removing}
            busy={pending}
            onPress={() => { void handleSave() }}
            buttonStyle={styles.actionButton}
          />
        </View>
      </View>
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  sheet: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingBottom: 8,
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
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
  optionalTriggers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionalChip: {
    minHeight: 32,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionalChipStandalone: {
    alignSelf: 'flex-start',
  },
  optionalChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  alternativesSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 10,
  },
  dayAltCard: {
    gap: 10,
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
