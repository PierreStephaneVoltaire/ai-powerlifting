import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, BarChart3, Copy, Plus } from 'lucide-react'
import { Badge, Button, Group, Modal, Select, Stack, Text } from '@mantine/core'
import { format } from 'date-fns'
import { useProgramStore } from '@/store/programStore'
import { useUiStore } from '@/store/uiStore'
import { useSettingsStore } from '@/store/settingsStore'
import { sessionMuscleSets } from '@/utils/sessionWorkload'
import { getDayOfWeek } from '@/utils/dates'
import { programWeekStartDate, trainingWeekForDate, weekStartForBlock } from '@/utils/weekStart'
import { displayWeight } from '@/utils/units'
import * as api from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'
import { formatPlannedExercise } from '@/utils/plannedPrescription'
import { useAssistant } from '@/components/assistant/useAssistant'
import { SessionEditorModal } from '@/components/designer/SessionEditorModal'
import {
  addDaysIso,
  buildDesignerCreateSessionPayload,
  buildDesignerSessionPlanPayload,
  createBlankSessionDraft,
  createDraftFromSession,
  executeWeekCopy,
  planWeekCopyOperations,
  resolveSessionTarget,
  sessionPlanSummary,
  type DesignerSessionDraft,
  type SessionTargetResolution,
  type WeekCopyCollisionMode,
} from '@/utils/designerSessionPlan'
import type { GlossaryExercise, PlannedExercise, Session } from '@powerlifting/types'

const MUSCLE_LABELS: Record<string, string> = {
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  tibialis_anterior: 'Tibialis Anterior',
  hip_flexors: 'Hip Flexors',
  adductors: 'Adductors',
  chest: 'Chest',
  triceps: 'Triceps',
  front_delts: 'Front Delts',
  side_delts: 'Side Delts',
  rear_delts: 'Rear Delts',
  lats: 'Lats',
  traps: 'Traps',
  rhomboids: 'Rhomboids',
  teres_major: 'Teres Major',
  biceps: 'Biceps',
  forearms: 'Forearms',
  erectors: 'Erectors',
  lower_back: 'Lower Back',
  core: 'Core',
  obliques: 'Obliques',
  serratus: 'Serratus',
}

export default function DesignerPage() {
  const { readOnly } = useAuth()
  const { program } = useProgramStore()
  const { pushToast } = useUiStore()
  const { unit } = useSettingsStore()
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const assistant = useAssistant('session-design', {}, readOnly)

  const block = 'current'
  const weekStartDay = useMemo(() => weekStartForBlock(program, block), [program])
  const todayStr = useMemo(() => format(new Date(), 'yyyy-MM-dd'), [])
  const defaultWeek = useMemo(() => {
    const weekParam = searchParams.get('week')
    if (weekParam) {
      const week = parseInt(weekParam, 10)
      if (!isNaN(week) && week > 0) return week
    }
    const calculated = trainingWeekForDate(todayStr, program?.meta?.program_start, weekStartDay)
    const totalWeeks = program?.phases?.length
      ? Math.max(...program.phases.map((p) => p.end_week))
      : 12
    return Math.min(calculated, totalWeeks)
  }, [searchParams, todayStr, program?.meta?.program_start, weekStartDay, program?.phases])

  const [selectedWeek, setSelectedWeek] = useState(defaultWeek)
  const [editingSession, setEditingSession] = useState<Session | null>(null)
  const [editingTarget, setEditingTarget] = useState<SessionTargetResolution | null>(null)
  const [editingOriginalDate, setEditingOriginalDate] = useState<string>('')
  const [isSessionEditorOpen, setIsSessionEditorOpen] = useState(false)
  const [sessionDraft, setSessionDraft] = useState<DesignerSessionDraft>(() =>
    createBlankSessionDraft(null),
  )
  const [isSaving, setIsSaving] = useState(false)
  const savingRef = useRef(false)
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])

  const [copySourceWeek, setCopySourceWeek] = useState<number | null>(null)
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false)
  const [copyCollisionMode, setCopyCollisionMode] = useState<WeekCopyCollisionMode>('add')
  const [isCopying, setIsCopying] = useState(false)
  const copyingRef = useRef(false)

  const phases = program?.phases || []

  useEffect(() => {
    api.fetchGlossary().then(setGlossary).catch(console.error)
  }, [])

  useEffect(() => {
    const current = searchParams.get('week')
    if (current !== String(selectedWeek)) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set('week', String(selectedWeek))
          return next
        },
        { replace: true },
      )
    }
  }, [selectedWeek])

  const totalWeeks = useMemo(() => {
    if (!phases.length) return 12
    return Math.max(...phases.map((p) => p.end_week))
  }, [phases])

  const weekOptions = useMemo(() => {
    return Array.from({ length: totalWeeks }, (_, i) => i + 1)
  }, [totalWeeks])

  const selectedPhase = useMemo(() => {
    return phases.find(
      (phase) =>
        (phase.block ?? 'current') === block &&
        selectedWeek >= phase.start_week &&
        selectedWeek <= phase.end_week,
    )
  }, [phases, block, selectedWeek])

  const weekSessions = useMemo(() => {
    return (program?.sessions || [])
      .filter((s) => s.week_number === selectedWeek)
      .filter((s) => (s.block ?? 'current') === block)
  }, [program?.sessions, selectedWeek, block])

  const selectedWeekStartDay = useMemo(() => weekStartForBlock(program, block), [program, block])

  const selectedWeekStartDate = useMemo(() => {
    return programWeekStartDate(program?.meta?.program_start, selectedWeek, selectedWeekStartDay)
  }, [program?.meta?.program_start, selectedWeek, selectedWeekStartDay])

  const selectedWeekDates = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => addDaysIso(selectedWeekStartDate, i))
  }, [selectedWeekStartDate])

  const selectableWeekDates = useMemo(() => {
    const programStart = program?.meta?.program_start
    return programStart ? selectedWeekDates.filter((date) => date >= programStart) : selectedWeekDates
  }, [program?.meta?.program_start, selectedWeekDates])

  const selectedWeekEndDate = selectedWeekDates[6] ?? selectedWeekStartDate

  const plannedMuscleVolume = useMemo(() => {
    const plannedEntries = weekSessions.flatMap((s) => s.planned_exercises ?? [])
    const mgSets = sessionMuscleSets(plannedEntries, glossary)

    const sorted = Object.entries(mgSets)
      .sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
      .map(([muscle, sets]) => ({ label: MUSCLE_LABELS[muscle] || muscle, sets: Number(sets) || 0 }))

    return sorted.slice(0, 5)
  }, [weekSessions, glossary])

  const plannedSbdSets = useMemo(() => {
    const plannedEntries = weekSessions.flatMap((s) => s.planned_exercises ?? [])
    const counts = { squat: 0, bench: 0, deadlift: 0 }
    for (const ex of plannedEntries) {
      const name = (ex.name || '').toLowerCase().trim()
      const sets = Number(ex.sets) || 0
      if (name.includes('squat') && !name.includes('split') && !name.includes('hack')) {
        counts.squat += sets
      } else if (name === 'bench' || name === 'bench press') {
        counts.bench += sets
      } else if (
        (name === 'deadlift' || name.includes('deadlift')) &&
        !name.includes('romanian') &&
        !name.includes('rdl')
      ) {
        counts.deadlift += sets
      }
    }
    return counts
  }, [weekSessions])

  function handleCopySessions(sourceWeek: number) {
    if (sourceWeek === selectedWeek) return
    const sourceSessions = (program?.sessions || [])
      .filter((s) => s.week_number === sourceWeek)
      .filter((s) => (s.block ?? 'current') === block)

    if (sourceSessions.length === 0) {
      pushToast({ message: `No sessions found in Week ${sourceWeek}`, type: 'error' })
      return
    }

    setCopySourceWeek(sourceWeek)
    setIsCopyModalOpen(true)
  }

  async function executeCopy() {
    if (!copySourceWeek || copyingRef.current || readOnly) return
    copyingRef.current = true
    setIsCopying(true)
    try {
      const operations = planWeekCopyOperations({
        allSessions: program?.sessions || [],
        sourceWeek: copySourceWeek,
        targetWeek: selectedWeek,
        block,
        targetPhase: selectedPhase,
        collisionMode: copyCollisionMode,
      })

      await executeWeekCopy(operations, {
        createSession: (session) => api.createSession(session, api.sessionTarget()),
        updateSessionPlan: (date, index, payload) => api.updateSessionPlan(date, index, payload),
      })

      setIsCopyModalOpen(false)
      pushToast({ message: `Sessions copied to Week ${selectedWeek}`, type: 'success' })
      await useProgramStore.getState().loadProgram()
    } catch (err) {
      console.error('Copy failed:', err)
      pushToast({ message: 'Failed to copy sessions: ' + err, type: 'error' })
    } finally {
      copyingRef.current = false
      setIsCopying(false)
    }
  }

  function openSessionEditor(session?: Session) {
    if (session) {
      const target = resolveSessionTarget(program?.sessions || [], session)
      setEditingSession(session)
      setEditingTarget(target)
      setEditingOriginalDate(session.date)
      setSessionDraft(createDraftFromSession(session))
    } else {
      setEditingSession(null)
      setEditingTarget(null)
      setEditingOriginalDate('')
      const usedDates = new Set(weekSessions.map((s) => s.date))
      const nextDate =
        selectableWeekDates.find((date) => !usedDates.has(date)) ??
        selectableWeekDates[0] ??
        selectedWeekStartDate
      setSessionDraft(createBlankSessionDraft(nextDate))
    }
    setIsSessionEditorOpen(true)
  }

  function closeSessionEditor() {
    if (savingRef.current) return
    setEditingSession(null)
    setEditingTarget(null)
    setEditingOriginalDate('')
    setIsSessionEditorOpen(false)
    setSessionDraft(createBlankSessionDraft(null))
  }

  async function saveSession() {
    if (savingRef.current || readOnly) return
    if (!sessionDraft.date) {
      pushToast({ message: 'Choose a session date before saving', type: 'error' })
      return
    }
    const dateStr = sessionDraft.date
    if (program?.meta?.program_start && dateStr < program.meta.program_start) {
      pushToast({ message: 'Session date is before program start', type: 'error' })
      return
    }

    savingRef.current = true
    setIsSaving(true)
    try {
      const day = getDayOfWeek(dateStr)

      if (editingSession) {
        const target = editingTarget ?? resolveSessionTarget(program?.sessions || [], editingSession)
        if (!target) {
          throw new Error('Could not resolve the session index for update')
        }
        const planPayload = buildDesignerSessionPlanPayload(sessionDraft, target.sessionId)
        await api.updateSessionPlan(editingOriginalDate, target.sameDayIndex, planPayload)
        if (dateStr !== editingOriginalDate) {
          await api.rescheduleSession(
            editingOriginalDate,
            target.sameDayIndex,
            dateStr,
            day,
            api.sessionTarget(target.sessionId),
          )
        }
      } else {
        const createPayload = buildDesignerCreateSessionPayload({
          draft: sessionDraft,
          date: dateStr,
          weekNumber: selectedWeek,
          block,
          phase: selectedPhase,
        })
        await api.createSession(createPayload, api.sessionTarget())
      }

      await useProgramStore.getState().loadProgram()
      savingRef.current = false
      setIsSaving(false)
      closeSessionEditor()
    } catch (err) {
      console.error('Failed to save session:', err)
      pushToast({ message: 'Failed to save session', type: 'error' })
      savingRef.current = false
      setIsSaving(false)
    }
  }

  async function deleteEditingSession() {
    if (!editingSession || savingRef.current || readOnly) return
    if (!confirm(t('confirm.deletePlannedSession'))) return
    const target = editingTarget ?? resolveSessionTarget(program?.sessions || [], editingSession)
    if (!target) {
      pushToast({ message: 'Failed to delete session', type: 'error' })
      return
    }
    savingRef.current = true
    setIsSaving(true)
    try {
      await api.deleteSession(
        editingOriginalDate,
        target.sameDayIndex,
        api.sessionTarget(target.sessionId),
      )
      pushToast({ message: t('session.deletedToast'), type: 'success' })
      await useProgramStore.getState().loadProgram()
      savingRef.current = false
      setIsSaving(false)
      closeSessionEditor()
    } catch (err) {
      console.error('Failed to delete session:', err)
      pushToast({ message: 'Failed to delete session', type: 'error' })
      savingRef.current = false
      setIsSaving(false)
    }
  }

  return (
    <div className="if-designer-session-page">
      {assistant.drawer}
      <div className="if-designer-breadcrumb">
        <Link to="/designer">Designer</Link> / <span>Session Design</span>
      </div>

      <div className="if-designer-top-bar">
        <div className="if-designer-page-title">Session Design</div>
        <div className="if-designer-top-right">
          {assistant.button}
          <Button
            variant="default"
            size="sm"
            h={44}
            disabled={selectedWeek <= 1 || readOnly}
            leftSection={<Copy size={14} />}
            onClick={() => handleCopySessions(selectedWeek - 1)}
            data-testid="designer-copy-prev"
          >
            Copy Previous
          </Button>
          <Button
            variant="default"
            size="sm"
            h={44}
            disabled={selectedWeek >= totalWeeks || readOnly}
            leftSection={<Copy size={14} />}
            onClick={() => handleCopySessions(selectedWeek + 1)}
            data-testid="designer-copy-next"
          >
            Copy Next
          </Button>
          <Button
            variant="filled"
            size="sm"
            h={44}
            leftSection={<Plus size={14} />}
            onClick={() => openSessionEditor()}
            disabled={readOnly}
            data-testid="designer-add-session"
          >
            Add Session
          </Button>
        </div>
      </div>

      <div className="if-designer-week-bar">
        <div className="if-designer-week-nav">
          <Button
            variant="default"
            size="sm"
            h={44}
            leftSection={<ArrowLeft size={14} />}
            disabled={selectedWeek <= 1}
            onClick={() => setSelectedWeek((prev) => prev - 1)}
          >
            Prev Week
          </Button>
          <Button
            variant="default"
            size="sm"
            h={44}
            rightSection={<ArrowRight size={14} />}
            disabled={selectedWeek >= totalWeeks}
            onClick={() => setSelectedWeek((prev) => prev + 1)}
          >
            Next Week
          </Button>
        </div>
        <Select
          size="sm"
          aria-label="Week"
          value={String(selectedWeek)}
          onChange={(value) => value != null && setSelectedWeek(Number(value))}
          data={weekOptions.map((w) => ({ value: String(w), label: `Week ${w}` }))}
          allowDeselect={false}
          w={130}
          styles={{ input: { minHeight: 44 } }}
        />
      </div>

      <div className="if-designer-vol-card">
        <div className="if-designer-vol-title">
          <BarChart3 size={16} /> Planned Weekly Volume
        </div>
        {(() => {
          const allItems = [
            ...plannedMuscleVolume,
            { label: 'Squat', sets: plannedSbdSets.squat },
            { label: 'Bench', sets: plannedSbdSets.bench },
            { label: 'Deadlift', sets: plannedSbdSets.deadlift },
          ].filter((item) => item.sets > 0)
          const maxSets = Math.max(...allItems.map((v) => v.sets), 1)
          const sbdLabels = new Set(['Squat', 'Bench', 'Deadlift'])
          if (allItems.length === 0) {
            return <div className="if-designer-add-help">No planned volume for this week.</div>
          }
          return allItems.map((item, i) => (
            <div className="if-designer-vol-row" key={`${item.label}-${i}`}>
              <span className="if-designer-vol-label">{item.label}</span>
              <span className="if-designer-vol-bar-wrap">
                <span
                  className="if-designer-vol-bar"
                  style={{
                    display: 'block',
                    width: `${(item.sets / maxSets) * 100}%`,
                    background: sbdLabels.has(item.label)
                      ? 'hsl(142,60%,45%)'
                      : 'hsl(214,70%,55%)',
                  }}
                />
              </span>
              <span className="if-designer-vol-count">
                {Number(item.sets).toFixed(1).replace(/\.0$/, '')} sets
              </span>
            </div>
          ))
        })()}
      </div>

      {weekSessions.length > 0 ? (
        <div className="if-designer-sess-grid">
          {weekSessions.map((session, i) => {
            const status = session.completed ? 'completed' : session.status || 'planned'
            const groups: Record<string, PlannedExercise[]> = {}
            for (const ex of session.planned_exercises || []) {
              if (!groups[ex.name]) groups[ex.name] = []
              groups[ex.name].push(ex)
            }
            const summary = sessionPlanSummary(session)
            const cardKey = session.id ? session.id : `${session.date}-${i}`
            const cardTestId = session.id
              ? `designer-session-card-${session.id}`
              : `designer-session-card-${session.date}-${i}`

            return (
              <button
                key={cardKey}
                type="button"
                className="if-designer-sess-card"
                disabled={readOnly}
                onClick={() => openSessionEditor(session)}
                data-testid={cardTestId}
              >
                <div className="if-designer-sess-head">
                  <span className="if-designer-sess-day">{session.day}</span>
                  <span className="if-designer-status-pill" data-status={status}>
                    {status}
                  </span>
                </div>
                <div className="if-designer-sess-date">{session.date}</div>

                {summary.hasFeatures && (
                  <div
                    className="if-designer-feature-row"
                    data-testid={`${cardTestId}-features`}
                  >
                    {summary.hasAnyCoachNotes && (
                      <Badge size="xs" variant="light" color="blue">
                        Coach cues
                      </Badge>
                    )}
                    {summary.substitutionCount > 0 && (
                      <Badge size="xs" variant="light" color="teal">
                        {summary.substitutionCount} swap
                        {summary.substitutionCount !== 1 ? 's' : ''}
                      </Badge>
                    )}
                    {summary.dayAltCount > 0 && (
                      <Badge size="xs" variant="light" color="violet">
                        {summary.dayAltCount} alt day
                        {summary.dayAltCount !== 1 ? 's' : ''}
                      </Badge>
                    )}
                  </div>
                )}

                {summary.hasSessionCoachNotes && (
                  <div
                    className="if-designer-coach-preview"
                    data-testid={`${cardTestId}-coach`}
                  >
                    Coach: {summary.trimmedSessionCoachNotes}
                  </div>
                )}

                {Object.entries(groups).length > 0 ? (
                  <div>
                    {Object.entries(groups).map(([name, items], j) => (
                      <div className="if-designer-ex-line" key={`${name}-${j}`}>
                        <span className="if-designer-ex-line-name">{name}</span>
                        <span className="if-designer-ex-line-sets">
                          {items
                            .map((item) =>
                              formatPlannedExercise(item, (kg) => displayWeight(kg, unit)),
                            )
                            .join('\n')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="if-designer-add-help">No exercises planned</div>
                )}

                {summary.dayAltCount > 0 && (
                  <div
                    className="if-designer-alt-summary"
                    data-testid={`${cardTestId}-alts`}
                  >
                    Alts:{' '}
                    {(session.alternatives ?? [])
                      .map((alt) => alt.label)
                      .filter(Boolean)
                      .join(', ')}
                  </div>
                )}

                {session.exercises?.length > 0 && (
                  <div className="if-designer-logged">
                    {session.exercises.length} exercises logged
                  </div>
                )}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="if-designer-empty">
          No sessions for Week {selectedWeek}. Click &quot;Add Session&quot; to plan one.
        </div>
      )}

      <SessionEditorModal
        opened={isSessionEditorOpen}
        editingSession={editingSession}
        draft={sessionDraft}
        selectedWeek={selectedWeek}
        selectedPhase={selectedPhase}
        selectedWeekStartDate={selectedWeekStartDate}
        minDate={selectableWeekDates[0] ?? selectedWeekStartDate}
        maxDate={selectedWeekEndDate}
        glossary={glossary}
        readOnly={readOnly}
        isSaving={isSaving}
        onChangeDraft={setSessionDraft}
        onSave={saveSession}
        onDelete={editingSession ? deleteEditingSession : undefined}
        onClose={closeSessionEditor}
      />

      <Modal
        opened={isCopyModalOpen}
        onClose={() => !isCopying && setIsCopyModalOpen(false)}
        title={t('designer.copyTitle', { sourceWeek: copySourceWeek, targetWeek: selectedWeek })}
      >
        <Stack gap="md">
          <Text size="sm">
            {t('designer.copyBody', { sourceWeek: copySourceWeek, targetWeek: selectedWeek })}
            <Text fw={700} c="orange" mt="sm">
              {t('designer.copyCompletedSafe')}
            </Text>
          </Text>

          <Select
            label={t('designer.copyCollisionLabel')}
            value={copyCollisionMode}
            onChange={(v) => v && setCopyCollisionMode(v as WeekCopyCollisionMode)}
            data={[
              { value: 'overwrite', label: t('designer.copyOverwrite') },
              { value: 'add', label: t('designer.copyAdd') },
            ]}
            allowDeselect={false}
            disabled={isCopying}
            data-testid="designer-copy-mode"
          />

          <Group justify="flex-end" mt="md">
            <Button
              variant="default"
              onClick={() => setIsCopyModalOpen(false)}
              disabled={isCopying}
            >
              {t('common.cancel')}
            </Button>
            <Button
              color="blue"
              onClick={executeCopy}
              loading={isCopying}
              disabled={readOnly || isCopying}
              data-testid="designer-copy-confirm"
            >
              {t('designer.copyButton')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  )
}
