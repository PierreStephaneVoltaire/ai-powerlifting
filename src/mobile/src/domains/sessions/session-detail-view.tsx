import type { ExerciseSetData, Session } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import {
  editableSession,
  fetchProgram,
  fetchSession,
  finalizeSessionForSave,
  normalizeSetData,
  replaceSession,
  sessionIndexForRoute,
  validateRpeValues,
} from './api'
import { phaseColor } from './phases'
import { SessionExerciseCard } from './session-exercise-card'

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'

function parseNumber(text: string): number | null {
  if (!text.trim()) return null
  const value = Number(text.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

function setDisplayValue(exercise: { sets_data?: ExerciseSetData[]; reps: number | null; kg: number | null; rpe?: number | null }, set: ExerciseSetData, field: keyof ExerciseSetData): string {
  const value = set[field] ?? (field === 'reps' ? exercise.reps : field === 'kg' ? exercise.kg : exercise.rpe) ?? null
  if (value === null) return ''
  return String(value)
}

export interface SessionDetailViewProps {
  testID?: string
}

export function SessionDetailView({ testID = 'session-detail-view' }: SessionDetailViewProps) {
  const colors = useThemeColors()
  const router = useRouter()
  const params = useLocalSearchParams<{ date?: string | string[]; index?: string | string[]; session?: string | string[] }>()
  const { readOnly: entryReadOnly } = useEntry()

  const date = firstString(params.date)
  const indexParam = firstString(params.index)
  const sessionParam = firstString(params.session)

  const [status, setStatus] = useState<LoadStatus>('loading')
  const [baseline, setBaseline] = useState<Session | null>(null)
  const [localSession, setLocalSession] = useState<Session | null>(null)
  const [sessionIndex, setSessionIndex] = useState(-1)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const hasChanges = useMemo(() => {
    if (!baseline || !localSession) return false
    return JSON.stringify(baseline) !== JSON.stringify(localSession)
  }, [baseline, localSession])

  const load = useCallback(async () => {
    if (!date) {
      setStatus('not-found')
      return
    }
    setStatus('loading')
    try {
      const program = await fetchProgram()
      const index = sessionIndexForRoute(program.sessions, date, indexParam, sessionParam)
      if (index < 0) {
        setStatus('not-found')
        return
      }
      const saved = await fetchSession(date, index, sessionParam ?? program.sessions[index]?.id)
      setSessionIndex(index)
      setBaseline(saved)
      setLocalSession(editableSession(saved))
      setDrafts({})
      setSaveError(null)
      setSavedAt(null)
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [date, indexParam, sessionParam])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) return
      await load()
    })()
    return () => { active = false }
  }, [load])

  const readOnly = entryReadOnly || !localSession

  const updateSet = useCallback((exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => {
    setLocalSession(previous => {
      if (!previous) return previous
      const exercises = previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise
        const setData = normalizeSetData(exercise).map((set, current) =>
          current === setIndex ? { ...set, ...patch } : set,
        )
        const first = setData[0]
        return first
          ? { ...exercise, sets_data: setData, reps: first.reps ?? 0, kg: first.kg, rpe: first.rpe }
          : { ...exercise, sets_data: setData }
      })
      return { ...previous, exercises }
    })
  }, [])

  const handleDraftChange = useCallback((key: string, text: string) => {
    setDrafts(previous => ({ ...previous, [key]: text }))
    const [exercisePart, setPart, field] = key.split(':')
    const exerciseIndex = Number(exercisePart)
    const setIndex = Number(setPart)
    if (!Number.isInteger(exerciseIndex) || !Number.isInteger(setIndex)) return
    const patch: Partial<ExerciseSetData> = {}
    if (field === 'reps') patch.reps = parseNumber(text)
    if (field === 'kg') patch.kg = parseNumber(text)
    if (field === 'rpe') patch.rpe = parseNumber(text)
    updateSet(exerciseIndex, setIndex, patch)
  }, [updateSet])

  const draftFor = useCallback((key: string): string => {
    if (key in drafts) return drafts[key]
    const [exercisePart, setPart, field] = key.split(':')
    const exerciseIndex = Number(exercisePart)
    const setIndex = Number(setPart)
    const exercise = localSession?.exercises[exerciseIndex]
    if (!exercise) return ''
    const setData = normalizeSetData(exercise)
    return setDisplayValue(exercise, setData[setIndex] ?? { reps: null, kg: null, rpe: null }, field as keyof ExerciseSetData)
  }, [drafts, localSession])

  const handleSave = useCallback(async () => {
    if (!localSession || !baseline || saving) return
    const rpeError = validateRpeValues(localSession)
    if (rpeError) {
      setSaveError(rpeError)
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const finalized = finalizeSessionForSave(localSession)
      const result = await replaceSession(baseline.date, sessionIndex, finalized)
      setBaseline(result.session)
      setLocalSession(editableSession(result.session))
      setDrafts({})
      setSavedAt(new Date().toISOString())
    } catch {
      setSaveError(t('sessions.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [localSession, baseline, saving, sessionIndex])

  usePreventRemove(hasChanges && !saving, ({ repeat }) => {
    Alert.alert(t('sessions.unsavedTitle'), t('sessions.unsavedMessage'), [
      { text: t('sessions.keepEditing'), style: 'cancel' },
      {
        text: t('sessions.discardChanges'),
        style: 'destructive',
        onPress: () => {
          repeat()
        },
      },
    ])
  })

  if (status === 'loading') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (status === 'not-found') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.sessionNotFound')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="session-detail-back"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.back')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  if (status === 'error' || !localSession || !baseline) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="session-detail-retry"
            onPress={() => { void load() }}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const phase = localSession.phase
  const accent = phase ? phaseColor(phase, []) : '#94a3b8'

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        onScroll={undefined}
      >
        <View style={[styles.header, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.headerDate, { color: colors.textPrimary }, tabularNums]}>
            {localSession.date} · {localSession.day}
          </Text>
          <View style={[styles.phasePill, { backgroundColor: colors.bgElevated }]}>
            <Text style={[styles.phaseText, { color: accent }]} numberOfLines={1}>
              {phase?.name || 'Session'}
            </Text>
          </View>
          <Text style={[styles.headerMeta, { color: colors.textSecondary }, tabularNums]}>
            {`${t('sessions.week')} ${localSession.week_number}`}
          </Text>
          {readOnly ? (
            <View style={[styles.readOnlyPill, { backgroundColor: colors.accentBlueDim }]}>
              <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('sessions.readOnly')}</Text>
            </View>
          ) : null}
        </View>

        {localSession.exercises.length === 0 ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.noExercises')}</Text>
          </View>
        ) : (
          localSession.exercises.map((exercise, exerciseIndex) => (
            <SessionExerciseCard
              key={exercise.id ?? `${exercise.name}-${exerciseIndex}`}
              exercise={exercise}
              exerciseIndex={exerciseIndex}
              disabled={readOnly}
              draftFor={draftFor}
              onDraftChange={handleDraftChange}
              onSetChange={updateSet}
            />
          ))
        )}

        {localSession.session_notes ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.sessionNotes')}</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>{localSession.session_notes}</Text>
          </View>
        ) : null}

        {saveError ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.destructive }]}>
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{saveError}</Text>
          </View>
        ) : null}

        {savedAt && !hasChanges ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('sessions.saved')}</Text>
          </View>
        ) : null}

        {!readOnly ? (
          <Pressable
            accessibilityRole="button"
            testID="session-save"
            disabled={saving || !hasChanges}
            onPress={() => { void handleSave() }}
            style={({ pressed }) => [
              styles.saveButton,
              { backgroundColor: colors.accent, opacity: saving || !hasChanges ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 16, fontWeight: '700' }}>
              {saving ? t('sessions.saving') : t('sessions.save')}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  )
}

function firstString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : value?.[0]
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 8,
  },
  header: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 6,
  },
  headerDate: {
    fontSize: 18,
    fontWeight: '700',
  },
  phasePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  phaseText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerMeta: {
    fontSize: 13,
  },
  readOnlyPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  saveButton: {
    minHeight: 50,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
})
