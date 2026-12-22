import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Save, Trash2 } from 'lucide-react'
import {
  Autocomplete,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import type {
  GlossaryExercise,
  Phase,
  PlannedExercise,
  PlannedExerciseAlternative,
  Session,
} from '@powerlifting/types'
import { getDayOfWeek } from '@/utils/dates'
import { hasNonEmptyText } from '@/utils/planAlternatives'
import {
  createDraftDayAlternative,
  createDraftExerciseAlternative,
  createDraftPlannedExercise,
  type DesignerSessionDraft,
  type DraftSessionAlternative,
} from '@/utils/designerSessionPlan'
import { PlannedExerciseBlock } from './PlannedExerciseBlock'
import { DayAlternativeCard } from './DayAlternativeCard'

interface Props {
  opened: boolean
  editingSession: Session | null
  draft: DesignerSessionDraft
  selectedWeek: number
  selectedPhase?: Phase
  selectedWeekStartDate: string
  minDate: string
  maxDate: string
  glossary: GlossaryExercise[]
  readOnly: boolean
  isSaving: boolean
  onChangeDraft: (updater: (current: DesignerSessionDraft) => DesignerSessionDraft) => void
  onSave: () => void
  onDelete?: () => void
  onClose: () => void
}

export function SessionEditorModal({
  opened,
  editingSession,
  draft,
  selectedWeek,
  selectedPhase,
  selectedWeekStartDate,
  minDate,
  maxDate,
  glossary,
  readOnly,
  isSaving,
  onChangeDraft,
  onSave,
  onDelete,
  onClose,
}: Props) {
  const { t } = useTranslation()
  const [exerciseSearch, setExerciseSearch] = useState('')
  const [sessionCoachNotesOpen, setSessionCoachNotesOpen] = useState(() =>
    hasNonEmptyText(draft.coach_notes),
  )

  useEffect(() => {
    if (!opened) {
      setExerciseSearch('')
      setSessionCoachNotesOpen(false)
      return
    }
    setSessionCoachNotesOpen(hasNonEmptyText(draft.coach_notes))
  }, [opened, editingSession])

  useEffect(() => {
    if (hasNonEmptyText(draft.coach_notes)) setSessionCoachNotesOpen(true)
  }, [draft.coach_notes])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const glossaryNames = useMemo(
    () => Array.from(new Set(glossary.map((entry) => entry.name))),
    [glossary],
  )

  const filteredAutocomplete = useMemo(() => {
    if (!exerciseSearch.trim()) return glossaryNames.slice(0, 10)
    const q = exerciseSearch.toLowerCase()
    return glossaryNames.filter((name) => name.toLowerCase().includes(q)).slice(0, 10)
  }, [glossaryNames, exerciseSearch])

  const inferredSessionDay = draft.date ? getDayOfWeek(draft.date) : null
  const showSessionCoachNotes = sessionCoachNotesOpen || hasNonEmptyText(draft.coach_notes)
  const dayAlternatives = draft.alternatives
  const controlsDisabled = readOnly || isSaving

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (over && active.id !== over.id) {
      onChangeDraft((current) => {
        const oldIndex = current.planned_exercises.findIndex((i) => i.draftKey === active.id)
        const newIndex = current.planned_exercises.findIndex((i) => i.draftKey === over.id)
        if (oldIndex < 0 || newIndex < 0) return current
        return {
          ...current,
          planned_exercises: arrayMove(current.planned_exercises, oldIndex, newIndex),
        }
      })
    }
  }

  function addExerciseByName(value: string) {
    const trimmed = value.trim()
    if (!trimmed) return
    const match = glossary.find((e) => e.name.toLowerCase() === trimmed.toLowerCase())
    const nextItem = createDraftPlannedExercise({
      name: match ? match.name : trimmed,
      ...(match ? { glossary_id: match.id } : {}),
      sets: 3,
      reps: 5,
      kg: null,
    })
    onChangeDraft((current) => ({
      ...current,
      planned_exercises: [...current.planned_exercises, nextItem],
    }))
    setExerciseSearch('')
  }

  function patchExercise(draftKey: string, patch: Partial<PlannedExercise>) {
    onChangeDraft((current) => ({
      ...current,
      planned_exercises: current.planned_exercises.map((item) => {
        if (item.draftKey !== draftKey) return item
        const nextEx: PlannedExercise = { ...item.exercise, ...patch }
        if ('set_plan' in patch && patch.set_plan === undefined) delete nextEx.set_plan
        if (nextEx.reps_max == null) delete nextEx.reps_max
        return { ...item, exercise: nextEx }
      }),
    }))
  }

  function moveExercise(draftKey: string, direction: -1 | 1) {
    onChangeDraft((current) => {
      const index = current.planned_exercises.findIndex((item) => item.draftKey === draftKey)
      const nextIndex = index + direction
      if (index < 0 || nextIndex < 0 || nextIndex >= current.planned_exercises.length) return current
      return {
        ...current,
        planned_exercises: arrayMove(current.planned_exercises, index, nextIndex),
      }
    })
  }

  function removeExercise(draftKey: string) {
    onChangeDraft((current) => ({
      ...current,
      planned_exercises: current.planned_exercises.filter((item) => item.draftKey !== draftKey),
    }))
  }

  function addExerciseAlternative(draftKey: string) {
    onChangeDraft((current) => ({
      ...current,
      planned_exercises: current.planned_exercises.map((item) =>
        item.draftKey === draftKey
          ? { ...item, alternatives: [...item.alternatives, createDraftExerciseAlternative()] }
          : item,
      ),
    }))
  }

  function patchExerciseAlternative(
    draftKey: string,
    altDraftKey: string,
    patch: Partial<PlannedExerciseAlternative>,
  ) {
    onChangeDraft((current) => ({
      ...current,
      planned_exercises: current.planned_exercises.map((item) =>
        item.draftKey === draftKey
          ? {
              ...item,
              alternatives: item.alternatives.map((sub) =>
                sub.draftKey === altDraftKey
                  ? { ...sub, alternative: { ...sub.alternative, ...patch } }
                  : sub,
              ),
            }
          : item,
      ),
    }))
  }

  function removeExerciseAlternative(draftKey: string, altDraftKey: string) {
    onChangeDraft((current) => ({
      ...current,
      planned_exercises: current.planned_exercises.map((item) =>
        item.draftKey === draftKey
          ? {
              ...item,
              alternatives: item.alternatives.filter((sub) => sub.draftKey !== altDraftKey),
            }
          : item,
      ),
    }))
  }

  function addDayAlternative() {
    onChangeDraft((current) => ({
      ...current,
      alternatives: [
        ...current.alternatives,
        createDraftDayAlternative(
          current.alternatives.length,
          current.alternatives.map((alt) => alt.id),
        ),
      ],
    }))
  }

  function updateDayAlternative(
    draftKey: string,
    updater: (current: DraftSessionAlternative) => DraftSessionAlternative,
  ) {
    onChangeDraft((current) => ({
      ...current,
      alternatives: current.alternatives.map((alt) =>
        alt.draftKey === draftKey ? updater(alt) : alt,
      ),
    }))
  }

  function removeDayAlternative(draftKey: string) {
    onChangeDraft((current) => ({
      ...current,
      alternatives: current.alternatives.filter((alt) => alt.draftKey !== draftKey),
    }))
  }

  return (
    <Modal
      opened={opened}
      onClose={isSaving ? () => {} : onClose}
      title={editingSession ? 'Edit Session' : 'Plan Session'}
      size="lg"
      classNames={{
        content: 'if-designer-modal-content',
        header: 'if-designer-modal-header',
        title: 'if-designer-modal-title',
        body: 'if-designer-modal-body',
      }}
      styles={{
        content: {
          maxHeight: 'calc(var(--app-viewport-height, 100dvh) - 32px)',
          display: 'flex',
          flexDirection: 'column',
        },
        body: {
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          paddingBottom: 'calc(var(--mantine-spacing-md) + env(safe-area-inset-bottom, 0px))',
        },
      }}
    >
      <div className="if-designer-modal-form" data-testid="designer-session-modal">
        <div>
          <DatePickerInput
            label="Date"
            value={draft.date}
            onChange={(date) => onChangeDraft((current) => ({ ...current, date }))}
            valueFormat="ddd MMM D, YYYY"
            defaultDate={selectedWeekStartDate}
            disabled={controlsDisabled}
            minDate={minDate}
            maxDate={maxDate}
            clearable={false}
          />
          <div className="if-designer-pill-row" style={{ marginTop: 8 }}>
            <span className="if-designer-pill-tag">Week {selectedWeek}</span>
            {inferredSessionDay && <span className="if-designer-pill-tag">{inferredSessionDay}</span>}
            <span className="if-designer-pill-tag if-designer-pill-tag-info">
              {selectedPhase?.name ?? 'Unscheduled'}
            </span>
          </div>
        </div>

        {showSessionCoachNotes && (
          <Textarea
            label="Coach Notes"
            size="xs"
            value={draft.coach_notes}
            onChange={(e) => {
              const coach_notes = e.currentTarget.value
              onChangeDraft((current) => ({ ...current, coach_notes }))
            }}
            autosize
            minRows={2}
            maxRows={4}
            disabled={controlsDisabled}
            data-testid="designer-session-coach-notes"
          />
        )}

        <div>
          <div className="if-designer-section-title">Planned Exercises</div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={draft.planned_exercises.map((ex) => ex.draftKey)}
              strategy={verticalListSortingStrategy}
            >
              <div className="if-designer-ex-list">
                {draft.planned_exercises.map((item, index) => (
                  <PlannedExerciseBlock
                    key={item.draftKey}
                    item={item}
                    glossary={glossary}
                    glossaryNames={glossaryNames}
                    onRemove={removeExercise}
                    onPatch={patchExercise}
                    onMoveUp={(key) => moveExercise(key, -1)}
                    onMoveDown={(key) => moveExercise(key, 1)}
                    onAddAlternative={addExerciseAlternative}
                    onPatchAlternative={patchExerciseAlternative}
                    onRemoveAlternative={removeExerciseAlternative}
                    canMoveUp={index > 0}
                    canMoveDown={index < draft.planned_exercises.length - 1}
                    readOnly={controlsDisabled}
                    testIdPrefix={`designer-ex-${index}`}
                  />
                ))}
                {draft.planned_exercises.length === 0 && (
                  <div className="if-designer-add-help">No exercises. Add below.</div>
                )}
              </div>
            </SortableContext>
          </DndContext>

          <Autocomplete
            value={exerciseSearch}
            onChange={setExerciseSearch}
            data={filteredAutocomplete}
            placeholder="Search exercises to add..."
            mt="sm"
            disabled={controlsDisabled}
            onOptionSubmit={addExerciseByName}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && exerciseSearch.trim()) {
                e.preventDefault()
                addExerciseByName(exerciseSearch)
                e.currentTarget.blur()
              }
            }}
            data-testid="designer-add-exercise-input"
          />
          <div className="if-designer-add-help">Select an exercise from the dropdown to add it.</div>
        </div>

        {!controlsDisabled && (!showSessionCoachNotes || dayAlternatives.length === 0) && (
          <Group gap="xs" wrap="wrap">
            {!showSessionCoachNotes && (
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<Plus size={12} />}
                onClick={() => setSessionCoachNotesOpen(true)}
                data-testid="designer-session-add-coach-notes"
              >
                Coach note
              </Button>
            )}
            {dayAlternatives.length === 0 && (
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<Plus size={12} />}
                onClick={addDayAlternative}
                data-testid="designer-add-day-alt"
              >
                Day alternative
              </Button>
            )}
          </Group>
        )}

        {dayAlternatives.length > 0 && (
          <>
            <Divider />

            <Group justify="space-between" align="center" wrap="wrap" gap="xs">
              <Group gap="xs">
                <Text size="sm" fw={500}>
                  Same-Day Workout Alternatives
                </Text>
                <Badge size="xs" variant="light" color="blue">
                  {dayAlternatives.length}
                </Badge>
              </Group>
              {!controlsDisabled && (
                <Button
                  size="compact-xs"
                  variant="light"
                  leftSection={<Plus size={12} />}
                  onClick={addDayAlternative}
                  data-testid="designer-add-day-alt"
                >
                  Add Day Alternative
                </Button>
              )}
            </Group>

            <Stack gap="sm">
              {dayAlternatives.map((alt, altIndex) => (
                <DayAlternativeCard
                  key={alt.draftKey}
                  alternative={alt}
                  altIndex={altIndex}
                  glossary={glossary}
                  glossaryNames={glossaryNames}
                  onChange={(updater) => updateDayAlternative(alt.draftKey, updater)}
                  onRemove={() => removeDayAlternative(alt.draftKey)}
                  readOnly={controlsDisabled}
                />
              ))}
            </Stack>
          </>
        )}

        <div className="if-designer-modal-foot">
          {editingSession && onDelete ? (
            <button
              type="button"
              className="if-designer-btn if-designer-btn-danger"
              disabled={controlsDisabled}
              onClick={onDelete}
              data-testid="designer-delete-session"
            >
              <Trash2 size={14} /> {t('designer.deleteSession')}
            </button>
          ) : (
            <Box />
          )}

          <div className="if-designer-modal-actions">
            <button
              type="button"
              className="if-designer-btn"
              onClick={onClose}
              disabled={isSaving}
              data-testid="designer-cancel-session"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="if-designer-btn if-designer-btn-primary"
              onClick={onSave}
              disabled={controlsDisabled}
              data-testid="designer-save-session"
            >
              <Save size={14} />
              {isSaving
                ? t('common.saving')
                : editingSession
                  ? t('designer.updateSession')
                  : t('designer.createSession')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
