import type { TemplateExercise, TemplateSession } from '@powerlifting/types'
import { useState } from 'react'
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import * as Crypto from 'expo-crypto'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ActionButton, Badge, FieldLabel, NumericField, SCREEN_RADIUS, SectionHeading, cardStyle } from './templates-ui'
import { clampRpe, parseNumberInput, templateDayIndex } from './templates-model'

const DAY_OPTIONS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
const LOAD_TYPES: readonly TemplateExercise['load_type'][] = ['percentage', 'absolute', 'rpe', 'duration', 'unresolvable']

interface SessionForm {
  week: string
  day: string
  label: string
  exercises: TemplateExercise[]
}

interface ExerciseForm {
  name: string
  sets: string
  reps: string
  load_type: TemplateExercise['load_type']
  load_value: string
  rpe_target: string
  notes: string
  glossary_id: string
}

const EMPTY_EXERCISE_FORM: ExerciseForm = {
  name: '',
  sets: '3',
  reps: '5',
  load_type: 'percentage',
  load_value: '0.8',
  rpe_target: '',
  notes: '',
  glossary_id: '',
}
function exerciseToForm(exercise: TemplateExercise): ExerciseForm {
  return {
    name: exercise.name,
    sets: String(exercise.sets ?? 1),
    reps: exercise.reps != null ? String(exercise.reps) : '',
    load_type: exercise.load_type ?? 'percentage',
    load_value: exercise.load_value != null ? String(exercise.load_value) : '',
    rpe_target: exercise.rpe_target != null ? String(exercise.rpe_target) : '',
    notes: exercise.notes ?? '',
    glossary_id: exercise.glossary_id ?? '',
  }
}

function formToExercise(form: ExerciseForm): TemplateExercise {
  const rawLoad = form.load_value.trim() ? Number(form.load_value) : null
  return {
    name: form.name.trim(),
    ...(form.glossary_id.trim() ? { glossary_id: form.glossary_id.trim() } : {}),
    sets: parseNumberInput(form.sets, 1),
    reps: form.reps.trim() ? Number(form.reps) : null,
    load_type: form.load_type,
    load_value: rawLoad != null && Number.isFinite(rawLoad) ? rawLoad : null,
    rpe_target: form.rpe_target.trim() ? clampRpe(Number(form.rpe_target)) : null,
    notes: form.notes.trim(),
  }
}

function newSessionId(): string {
  return `tpl-${Crypto.randomUUID()}`
}
export function TemplateSessionsEditor({
  sessions,
  onChange,
  disabled = false,
}: {
  sessions: TemplateSession[]
  onChange: (sessions: TemplateSession[]) => void
  disabled?: boolean
}) {
  const colors = useThemeColors()
  const [form, setForm] = useState<SessionForm | null>(null)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)

  const weeks = Array.from(new Set(sessions.map(session => session.week_number))).sort((a, b) => a - b)

  const openNew = () => {
    const nextWeek = sessions.length ? Math.max(...sessions.map(session => session.week_number)) + 1 : 1
    setForm({ week: String(nextWeek), day: 'Monday', label: '', exercises: [] })
    setEditingSessionId(null)
  }

  const openEdit = (session: TemplateSession) => {
    setForm({
      week: String(session.week_number),
      day: session.day_of_week,
      label: session.label,
      exercises: session.exercises.map(exercise => ({ ...exercise })),
    })
    setEditingSessionId(session.id)
  }

  const close = () => {
    setForm(null)
    setEditingSessionId(null)
  }

  const save = () => {
    if (!form) return
    const saved: TemplateSession = {
      id: editingSessionId ?? newSessionId(),
      week_number: parseNumberInput(form.week, 1),
      day_of_week: form.day,
      day_index: templateDayIndex(form.day),
      label: form.label.trim(),
      exercises: form.exercises,
    }
    const exists = sessions.some(session => session.id === saved.id)
    const updated = exists
      ? sessions.map(session => (session.id === saved.id ? saved : session))
      : [...sessions, saved]
    updated.sort(
      (a, b) => a.week_number - b.week_number || templateDayIndex(a.day_of_week) - templateDayIndex(b.day_of_week),
    )
    onChange(updated)
    close()
  }

  const remove = (id: string, label: string) => {
    Alert.alert(t('templates.deleteSessionTitle'), t('templates.deleteSessionBody', { name: label || id }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: () => onChange(sessions.filter(session => session.id !== id)),
      },
    ])
  }

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <SectionHeading title={t('templates.sessionsHeading')} testID="template-sessions-heading" />
        <ActionButton label={t('templates.addSession')} testID="template-session-add" onPress={openNew} disabled={disabled} />
      </View>
      {weeks.length === 0 ? (
        <View style={[cardStyle(colors), styles.emptyCard]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
            {t('templates.noSessions')}
          </Text>
        </View>
      ) : (
        weeks.map(week => {
          const weekSessions = sessions
            .filter(session => session.week_number === week)
            .sort((a, b) => templateDayIndex(a.day_of_week) - templateDayIndex(b.day_of_week))
          return (
            <View key={week} style={styles.weekGroup}>
              <Text style={[styles.weekHeading, { color: colors.textSecondary }]}>
                {t('templates.weekLabel', { week })}
              </Text>
              {weekSessions.map(session => (
                <View
                  key={session.id}
                  style={[cardStyle(colors), styles.sessionCard]}
                  testID={`template-session-row-${session.id}`}
                >
                  <View style={styles.sessionHeader}>
                    <Text style={[styles.phaseName, { color: colors.textPrimary }]} numberOfLines={1}>
                      {`${session.day_of_week}${session.label ? ` · ${session.label}` : ''}`}
                    </Text>
                    <View style={styles.phaseActions}>
                      <ActionButton
                        label={t('common.edit')}
                        testID={`template-session-edit-${session.id}`}
                        onPress={() => openEdit(session)}
                        disabled={disabled}
                      />
                      <ActionButton
                        label={t('common.delete')}
                        testID={`template-session-delete-${session.id}`}
                        destructive
                        onPress={() => remove(session.id, session.label)}
                        disabled={disabled}
                      />
                    </View>
                  </View>
                  <Text style={[styles.phaseMeta, { color: colors.textSecondary }]}>
                    {t('templates.exerciseCount', { count: session.exercises.length })}
                  </Text>
                  {session.exercises.slice(0, 4).map((exercise, index) => (
                    <Text
                      key={`${session.id}-${index}`}
                      style={[styles.exerciseLine, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {`${exercise.name} · ${exercise.sets} × ${exercise.reps ?? ''}`}
                    </Text>
                  ))}
                  {session.exercises.length > 4 ? (
                    <Text style={[styles.exerciseLine, { color: colors.textMuted }]}>
                      {t('templates.moreExercises', { count: session.exercises.length - 4 })}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )
        })
      )}

      <Modal visible={form != null} animationType="slide" transparent onRequestClose={close}>
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            style={styles.modalBackdropPress}
            onPress={close}
          />
          <View style={[styles.modalSheet, { backgroundColor: colors.bgSurface }]} testID="template-session-modal">
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
              {editingSessionId ? t('templates.editSession') : t('templates.addSessionTitle')}
            </Text>
            {form ? (
              <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled">
                <View style={styles.modalBody}>
                  <View style={styles.modalRow}>
                    <NumericField
                      label={t('templates.weekLabelField')}
                      value={form.week}
                      onChange={value =>
                        setForm(current => (current ? { ...current, week: value.replace(/[^\d]/g, '') } : current))
                      }
                      testID="template-session-week"
                    />
                    <View style={styles.dayPicker}>
                      <FieldLabel label={t('templates.dayLabel')} />
                      <View style={styles.dayChips}>
                        {DAY_OPTIONS.map(day => {
                          const active = form.day === day
                          return (
                            <Pressable
                              key={day}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              testID={`template-session-day-${day}`}
                              onPress={() => setForm(current => (current ? { ...current, day } : current))}
                              style={({ pressed }) => [
                                styles.dayChip,
                                {
                                  backgroundColor: active ? colors.accent : colors.bgElevated,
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
                                {day.slice(0, 3)}
                              </Text>
                            </Pressable>
                          )
                        })}
                      </View>
                    </View>
                  </View>
                  <NumericField
                    label={t('templates.sessionLabelLabel')}
                    value={form.label}
                    onChange={value => setForm(current => (current ? { ...current, label: value } : current))}
                    testID="template-session-label"
                  />
                  <View style={styles.sectionHeader}>
                    <FieldLabel label={t('templates.exercisesLabel')} />
                    <ActionButton
                      label={t('templates.addExercise')}
                      testID="template-session-exercise-add"
                      onPress={() =>
                        setForm(current =>
                          current
                            ? { ...current, exercises: [...current.exercises, formToExercise(EMPTY_EXERCISE_FORM)] }
                            : current,
                        )
                      }
                    />
                  </View>
                  {form.exercises.map((exercise, index) => (
                    <ExerciseRow
                      key={index}
                      exercise={exercise}
                      onChange={updated =>
                        setForm(current =>
                          current
                            ? {
                                ...current,
                                exercises: current.exercises.map((item, position) =>
                                  position === index ? updated : item,
                                ),
                              }
                            : current,
                        )
                      }
                      onRemove={() =>
                        setForm(current =>
                          current
                            ? { ...current, exercises: current.exercises.filter((_, position) => position !== index) }
                            : current,
                        )
                      }
                    />
                  ))}
                </View>
              </ScrollView>
            ) : null}
            <View style={styles.modalActions}>
              <ActionButton label={t('common.cancel')} testID="template-session-cancel" onPress={close} />
              <ActionButton
                label={editingSessionId ? t('templates.updateSession') : t('templates.addSessionButton')}
                testID="template-session-save"
                prominent
                onPress={save}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

function ExerciseRow({
  exercise,
  onChange,
  onRemove,
}: {
  exercise: TemplateExercise
  onChange: (exercise: TemplateExercise) => void
  onRemove: () => void
}) {
  const colors = useThemeColors()
  const [form, setForm] = useState<ExerciseForm>(exerciseToForm(exercise))

  const update = (patch: Partial<ExerciseForm>) => {
    const next = { ...form, ...patch }
    setForm(next)
    onChange(formToExercise(next))
  }

  return (
    <View style={[cardStyle(colors), styles.exerciseCard]} testID="template-session-exercise-row">
      <NumericField
        label={t('templates.exerciseNameLabel')}
        value={form.name}
        onChange={value => update({ name: value })}
        testID="template-exercise-name"
      />
      <View style={styles.modalRow}>
        <NumericField
          label={t('templates.setsLabel')}
          value={form.sets}
          onChange={value => update({ sets: value.replace(/[^\d]/g, '') })}
          testID="template-exercise-sets"
        />
        <NumericField
          label={t('templates.repsLabel')}
          value={form.reps}
          onChange={value => update({ reps: value.replace(/[^\d]/g, '') })}
          testID="template-exercise-reps"
        />
      </View>
      <View style={styles.modalRow}>
        <NumericField
          label={t('templates.loadValueLabel')}
          value={form.load_value}
          onChange={value => update({ load_value: value.replace(/[^\d.]/g, '') })}
          testID="template-exercise-load"
        />
        <NumericField
          label={t('templates.rpeTargetLabel')}
          value={form.rpe_target}
          onChange={value => update({ rpe_target: value.replace(/[^\d.]/g, '') })}
          testID="template-exercise-rpe"
        />
      </View>
      <View style={styles.loadTypes}>
        {LOAD_TYPES.map(type => {
          const active = form.load_type === type
          return (
            <Pressable
              key={type}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              testID={`template-exercise-loadtype-${type}`}
              onPress={() => update({ load_type: type })}
              style={({ pressed }) => [
                styles.dayChip,
                {
                  backgroundColor: active ? colors.accent : colors.bgElevated,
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
      <NumericField
        label={t('templates.notesLabel')}
        value={form.notes}
        onChange={value => update({ notes: value })}
        testID="template-exercise-notes"
        multiline
        numberOfLines={2}
      />
      <View style={styles.exerciseActions}>
        <Badge label={form.load_type} tone="neutral" />
        <ActionButton label={t('common.remove')} testID="template-exercise-remove" destructive onPress={onRemove} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  emptyCard: {
    alignItems: 'center',
  },
  weekGroup: {
    gap: 8,
  },
  weekHeading: {
    fontSize: 15,
    fontWeight: '700',
  },
  sessionCard: {
    gap: 4,
  },
  sessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  phaseName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  phaseActions: {
    flexDirection: 'row',
    gap: 6,
  },
  phaseMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  exerciseLine: {
    fontSize: 12,
    lineHeight: 17,
  },
  exerciseCard: {
    gap: 8,
  },
  loadTypes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  exerciseActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalBackdropPress: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalSheet: {
    borderTopLeftRadius: SCREEN_RADIUS,
    borderTopRightRadius: SCREEN_RADIUS,
    padding: 16,
    paddingBottom: 24,
    gap: 12,
    maxHeight: '88%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalScroll: {
    flexGrow: 0,
  },
  modalBody: {
    gap: 12,
  },
  modalRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
  },
  dayPicker: {
    flex: 1,
    gap: 6,
  },
  dayChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  dayChip: {
    minHeight: 32,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
