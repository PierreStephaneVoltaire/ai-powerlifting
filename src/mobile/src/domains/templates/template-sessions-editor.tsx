import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import * as Crypto from 'expo-crypto'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import {
  ActionButton,
  Badge,
  CoachCueBanner,
  FieldLabel,
  NumericField,
  SectionHeading,
  TextField,
  cardStyle,
} from './templates-ui'
import {
  coachNoteText,
  countTemplateDayAlternatives,
  countTemplateSubstitutions,
  normalizeTemplateSession,
  parseNumberInput,
  templateDayIndex,
  templatePrescription,
  type TemplateExerciseWithPlan,
  type TemplateSessionAlternative,
  type TemplateSessionWithPlan,
} from './templates-model'
import { TemplateExerciseEditor, createEmptyTemplateExercise } from './template-exercise-editor'
import { hasTemplateSessionFeatures } from './template-plan-visibility'

const DAY_OPTIONS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

export interface SessionForm {
  week: string
  day: string
  label: string
  coach_notes: string
  coachNotesOpen: boolean
  openDayAltCoachNotes: Record<string, boolean>
  exercises: TemplateExerciseWithPlan[]
  alternatives: TemplateSessionAlternative[]
}

export function TemplateSessionFormBody({
  form,
  onChange,
}: {
  form: SessionForm
  onChange: (updater: (current: SessionForm) => SessionForm) => void
}) {
  const colors = useThemeColors()
  const showSessionCoachNotes = form.coachNotesOpen || Boolean(coachNoteText(form.coach_notes))
  return (
    <View style={styles.modalBody} testID="template-session-form-body">
      <View style={styles.modalRow}>
        <NumericField
          label={t('templates.weekLabelField')}
          value={form.week}
          onChange={value => onChange(current => ({ ...current, week: value.replace(/[^\d]/g, '') }))}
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
                  onPress={() => onChange(current => ({ ...current, day }))}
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
      <TextField
        label={t('templates.sessionLabelLabel')}
        value={form.label}
        onChange={value => onChange(current => ({ ...current, label: value }))}
        testID="template-session-label"
      />
      {showSessionCoachNotes ? (
        <TextField
          label={t('templates.sessionCoachNotesLabel')}
          value={form.coach_notes}
          onChange={value => onChange(current => ({ ...current, coach_notes: value }))}
          placeholder={t('templates.sessionCoachNotesPlaceholder')}
          testID="template-session-coach-notes"
          multiline
          numberOfLines={2}
        />
      ) : null}

      <View style={styles.sectionHeader}>
        <FieldLabel label={t('templates.exercisesLabel')} />
        <ActionButton
          label={t('templates.addExercise')}
          testID="template-session-exercise-add"
          onPress={() => onChange(current => ({ ...current, exercises: [...current.exercises, createEmptyTemplateExercise()] }))}
        />
      </View>
      {form.exercises.map((exercise, index) => (
        <TemplateExerciseEditor
          key={`primary-ex-${index}`}
          exercise={exercise}
          testIDPrefix={`template-exercise-${index}`}
          onChange={updated =>
            onChange(current => ({
              ...current,
              exercises: current.exercises.map((item, position) => (position === index ? updated : item)),
            }))
          }
          onRemove={() =>
            onChange(current => ({
              ...current,
              exercises: current.exercises.filter((_, position) => position !== index),
            }))
          }
        />
      ))}

      {!showSessionCoachNotes || form.alternatives.length === 0 ? (
        <View style={styles.optionalTriggers} testID="template-session-optional-triggers">
          {!showSessionCoachNotes ? (
            <Pressable
              accessibilityRole="button"
              testID="template-session-add-coach-notes"
              onPress={() => onChange(current => ({ ...current, coachNotesOpen: true }))}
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
          {form.alternatives.length === 0 ? (
            <Pressable
              accessibilityRole="button"
              testID="template-day-alt-add"
              onPress={() =>
                onChange(current => ({
                  ...current,
                  alternatives: [
                    {
                      id: newAlternativeId(),
                      label: t('templates.dayAlternativeDefault', { index: 1 }),
                      coach_notes: '',
                      exercises: [],
                    },
                  ],
                }))
              }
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

      {form.alternatives.length > 0 ? (
        <View
          style={[styles.alternativesSection, { borderColor: colors.borderSubtle }]}
          testID="template-day-alternatives-section"
        >
          <View style={styles.sectionHeader}>
            <FieldLabel label={t('templates.dayAlternativesHeading')} />
            <ActionButton
              label={t('templates.addDayAlternative')}
              testID="template-day-alt-add"
              onPress={() =>
                onChange(current => ({
                  ...current,
                  alternatives: [
                    ...current.alternatives,
                    {
                      id: newAlternativeId(),
                      label: t('templates.dayAlternativeDefault', {
                        index: current.alternatives.length + 1,
                      }),
                      coach_notes: '',
                      exercises: [],
                    },
                  ],
                }))
              }
            />
          </View>

          {form.alternatives.map((alternative, altIndex) => {
            const showAltCoachNotes =
              Boolean(form.openDayAltCoachNotes[alternative.id]) ||
              Boolean(coachNoteText(alternative.coach_notes))
            return (
              <View
                key={alternative.id}
                style={[cardStyle(colors), styles.dayAltCard, { backgroundColor: colors.bgBase }]}
                testID={`template-day-alt-${altIndex}`}
              >
                <View style={styles.sectionHeader}>
                  <Badge
                    label={alternative.label || t('templates.dayAlternativeDefault', { index: altIndex + 1 })}
                    tone="warning"
                  />
                  <ActionButton
                    label={t('common.remove')}
                    testID={`template-day-alt-remove-${altIndex}`}
                    destructive
                    onPress={() =>
                      onChange(current => ({
                        ...current,
                        alternatives: current.alternatives.filter((_, position) => position !== altIndex),
                      }))
                    }
                  />
                </View>
                <TextField
                  label={t('templates.dayAlternativeLabel')}
                  value={alternative.label}
                  onChange={value =>
                    onChange(current => ({
                      ...current,
                      alternatives: current.alternatives.map((item, position) =>
                        position === altIndex ? { ...item, label: value } : item,
                      ),
                    }))
                  }
                  placeholder={t('templates.dayAlternativeLabelPlaceholder')}
                  testID={`template-day-alt-label-${altIndex}`}
                />
                {showAltCoachNotes ? (
                  <TextField
                    label={t('templates.sessionCoachNotesLabel')}
                    value={alternative.coach_notes ?? ''}
                    onChange={value =>
                      onChange(current => ({
                        ...current,
                        alternatives: current.alternatives.map((item, position) =>
                          position === altIndex ? { ...item, coach_notes: value } : item,
                        ),
                      }))
                    }
                    placeholder={t('templates.sessionCoachNotesPlaceholder')}
                    testID={`template-day-alt-coach-notes-${altIndex}`}
                    multiline
                    numberOfLines={2}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    testID={`template-day-alt-add-coach-notes-${altIndex}`}
                    onPress={() =>
                      onChange(current => ({
                        ...current,
                        openDayAltCoachNotes: {
                          ...current.openDayAltCoachNotes,
                          [alternative.id]: true,
                        },
                      }))
                    }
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
                <View style={styles.sectionHeader}>
                  <FieldLabel label={t('templates.exercisesLabel')} />
                  <ActionButton
                    label={t('templates.addExercise')}
                    testID={`template-day-alt-exercise-add-${altIndex}`}
                    onPress={() =>
                      onChange(current => ({
                        ...current,
                        alternatives: current.alternatives.map((item, position) =>
                          position === altIndex
                            ? { ...item, exercises: [...item.exercises, createEmptyTemplateExercise()] }
                            : item,
                        ),
                      }))
                    }
                  />
                </View>
                {alternative.exercises.map((altExercise, exIndex) => (
                  <TemplateExerciseEditor
                    key={`${alternative.id}-ex-${exIndex}`}
                    exercise={altExercise}
                    testIDPrefix={`template-day-alt-${altIndex}-exercise-${exIndex}`}
                    onChange={updated =>
                      onChange(current => ({
                        ...current,
                        alternatives: current.alternatives.map((item, position) =>
                          position === altIndex
                            ? {
                                ...item,
                                exercises: item.exercises.map((entry, pos) =>
                                  pos === exIndex ? updated : entry,
                                ),
                              }
                            : item,
                        ),
                      }))
                    }
                    onRemove={() =>
                      onChange(current => ({
                        ...current,
                        alternatives: current.alternatives.map((item, position) =>
                          position === altIndex
                            ? {
                                ...item,
                                exercises: item.exercises.filter((_, pos) => pos !== exIndex),
                              }
                            : item,
                        ),
                      }))
                    }
                  />
                ))}
              </View>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

function newSessionId(): string {
  return `tpl-${Crypto.randomUUID()}`
}

function newAlternativeId(): string {
  return `alt-${Crypto.randomUUID()}`
}

function cloneExercise(exercise: TemplateExerciseWithPlan): TemplateExerciseWithPlan {
  return {
    ...exercise,
    ...(exercise.alternatives?.length
      ? { alternatives: exercise.alternatives.map(substitute => ({ ...substitute })) }
      : {}),
  }
}

function cloneDayAlternative(alternative: TemplateSessionAlternative): TemplateSessionAlternative {
  return {
    id: alternative.id,
    label: alternative.label,
    coach_notes: alternative.coach_notes ?? '',
    exercises: (alternative.exercises ?? []).map(cloneExercise),
  }
}

export function TemplateSessionsEditor({
  sessions,
  onChange,
  disabled = false,
}: {
  sessions: TemplateSessionWithPlan[]
  onChange: (sessions: TemplateSessionWithPlan[]) => void
  disabled?: boolean
}) {
  const colors = useThemeColors()
  const { height: windowHeight } = useWindowDimensions()
  const [form, setForm] = useState<SessionForm | null>(null)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)

  const weeks = Array.from(new Set(sessions.map(session => session.week_number))).sort((a, b) => a - b)

  const openNew = () => {
    const nextWeek = sessions.length ? Math.max(...sessions.map(session => session.week_number)) + 1 : 1
    setForm({
      week: String(nextWeek),
      day: 'Monday',
      label: '',
      coach_notes: '',
      coachNotesOpen: false,
      openDayAltCoachNotes: {},
      exercises: [],
      alternatives: [],
    })
    setEditingSessionId(null)
  }

  const openEdit = (session: TemplateSessionWithPlan) => {
    setForm({
      week: String(session.week_number),
      day: session.day_of_week,
      label: session.label,
      coach_notes: session.coach_notes ?? '',
      coachNotesOpen: Boolean(coachNoteText(session.coach_notes)),
      openDayAltCoachNotes: {},
      exercises: (session.exercises ?? []).map(cloneExercise),
      alternatives: (session.alternatives ?? []).map(cloneDayAlternative),
    })
    setEditingSessionId(session.id)
  }

  const close = () => {
    setForm(null)
    setEditingSessionId(null)
  }

  const save = () => {
    if (!form) return
    const saved = normalizeTemplateSession(
      {
        id: editingSessionId ?? newSessionId(),
        week_number: parseNumberInput(form.week, 1),
        day_of_week: form.day,
        day_index: templateDayIndex(form.day),
        label: form.label,
        coach_notes: form.coach_notes,
        exercises: form.exercises,
        alternatives: form.alternatives,
      },
      newAlternativeId,
    )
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
              {weekSessions.map(session => {
                const subCount = countTemplateSubstitutions(session)
                const dayAltCount = countTemplateDayAlternatives(session)
                const sessionCue = coachNoteText(session.coach_notes)
                const hasBadges = subCount > 0 || dayAltCount > 0
                const hasFeatures = hasTemplateSessionFeatures(session)
                return (
                  <View
                    key={session.id}
                    style={[cardStyle(colors), hasFeatures ? styles.sessionCard : styles.sessionCardPlain]}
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
                    {hasBadges ? (
                      <View style={styles.metaBadgeRow}>
                        <Text style={[styles.phaseMeta, { color: colors.textSecondary }]}>
                          {t('templates.exerciseCount', { count: session.exercises.length })}
                        </Text>
                        {subCount > 0 ? (
                          <Badge
                            label={
                              subCount === 1
                                ? t('templates.substitutionBadge', { count: 1 })
                                : t('templates.substitutionsBadge', { count: subCount })
                            }
                            tone="accent"
                          />
                        ) : null}
                        {dayAltCount > 0 ? (
                          <Badge
                            label={
                              dayAltCount === 1
                                ? t('templates.dayAlternativeBadge', { count: 1 })
                                : t('templates.dayAlternativesBadge', { count: dayAltCount })
                            }
                            tone="warning"
                          />
                        ) : null}
                      </View>
                    ) : (
                      <Text style={[styles.phaseMeta, { color: colors.textSecondary }]}>
                        {t('templates.exerciseCount', { count: session.exercises.length })}
                      </Text>
                    )}
                    {sessionCue ? (
                      <CoachCueBanner note={sessionCue} compact testID={`template-session-cue-${session.id}`} />
                    ) : null}
                    {session.exercises.slice(0, 4).map((exercise, index) => (
                      <Text
                        key={`${session.id}-${index}`}
                        style={[styles.exerciseLine, { color: colors.textMuted }]}
                        numberOfLines={1}
                      >
                        {`${exercise.name} · ${templatePrescription(exercise)}${
                          exercise.alternatives?.length ? ` (+${exercise.alternatives.length} sub)` : ''
                        }${coachNoteText(exercise.coach_notes) ? ' · cue' : ''}`}
                      </Text>
                    ))}
                    {session.exercises.length > 4 ? (
                      <Text style={[styles.exerciseLine, { color: colors.textMuted }]}>
                        {t('templates.moreExercises', { count: session.exercises.length - 4 })}
                      </Text>
                    ) : null}
                    {(session.alternatives ?? []).length > 0 ? (
                      <Text style={[styles.exerciseLine, { color: colors.accent }]} numberOfLines={1}>
                        {(session.alternatives ?? []).map(alt => alt.label).join(' · ')}
                      </Text>
                    ) : null}
                  </View>
                )
              })}
            </View>
          )
        })
      )}

      <BottomSheet index={form != null ? 0 : -1} snapPoints={['90%']} onClose={close}>
        <View style={styles.modalSheet} testID="template-session-modal">
          <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
            {editingSessionId ? t('templates.editSession') : t('templates.addSessionTitle')}
          </Text>
          {form ? (
            <ScrollView
              style={[styles.modalScroll, { maxHeight: Math.max(320, Math.round(windowHeight * 0.66)) }]}
              keyboardShouldPersistTaps="handled"
            >
              <TemplateSessionFormBody
                form={form}
                onChange={updater => setForm(current => (current ? updater(current) : current))}
              />
            </ScrollView>
          ) : null}
          <View style={styles.modalActions}>
            <View style={styles.modalActionItem}>
              <ActionButton label={t('common.cancel')} testID="template-session-cancel" onPress={close} />
            </View>
            <View style={styles.modalActionItem}>
              <ActionButton
                label={editingSessionId ? t('templates.updateSession') : t('templates.addSessionButton')}
                testID="template-session-save"
                prominent
                onPress={save}
              />
            </View>
          </View>
        </View>
      </BottomSheet>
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
    gap: 6,
  },
  sessionCardPlain: {
    gap: 4,
  },
  sessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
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
  modalSheet: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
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
  scheduleFields: {
    gap: 10,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  modalActionItem: {
    flex: 1,
  },
  modalActionItem: {
    flex: 1,
  },
  dayPicker: {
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
})
