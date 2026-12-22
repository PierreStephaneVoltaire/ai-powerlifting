import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { ActionIcon, Autocomplete, Button, Group, Stack, Textarea, TextInput } from '@mantine/core'
import { arrayMove } from '@dnd-kit/sortable'
import type {
  GlossaryExercise,
  PlannedExercise,
  PlannedExerciseAlternative,
} from '@powerlifting/types'
import { hasNonEmptyText } from '@/utils/planAlternatives'
import {
  createDraftExerciseAlternative,
  createDraftPlannedExercise,
  type DraftPlannedExercise,
  type DraftSessionAlternative,
} from '@/utils/designerSessionPlan'
import { PlannedExerciseBlock } from './PlannedExerciseBlock'

interface Props {
  alternative: DraftSessionAlternative
  altIndex: number
  glossary: GlossaryExercise[]
  glossaryNames: string[]
  onChange: (updater: (current: DraftSessionAlternative) => DraftSessionAlternative) => void
  onRemove: () => void
  readOnly?: boolean
}

export function DayAlternativeCard({
  alternative,
  altIndex,
  glossary,
  glossaryNames,
  onChange,
  onRemove,
  readOnly = false,
}: Props) {
  const [coachNotesOpen, setCoachNotesOpen] = useState(() =>
    hasNonEmptyText(alternative.coach_notes),
  )
  const [exerciseSearch, setExerciseSearch] = useState('')

  useEffect(() => {
    if (hasNonEmptyText(alternative.coach_notes)) setCoachNotesOpen(true)
  }, [alternative.coach_notes])

  const showCoachNotes = coachNotesOpen || hasNonEmptyText(alternative.coach_notes)
  const testIdPrefix = `designer-day-alt-${altIndex}`

  const filteredAutocomplete = useMemo(() => {
    if (!exerciseSearch.trim()) return glossaryNames.slice(0, 10)
    const q = exerciseSearch.toLowerCase()
    return glossaryNames.filter((name) => name.toLowerCase().includes(q)).slice(0, 10)
  }, [glossaryNames, exerciseSearch])

  function updateExercises(
    updater: (items: DraftPlannedExercise[]) => DraftPlannedExercise[],
  ) {
    onChange((current) => ({
      ...current,
      planned_exercises: updater(current.planned_exercises),
    }))
  }

  function addExerciseByName(value: string) {
    const trimmed = value.trim()
    if (!trimmed) return
    const match = glossary.find((entry) => entry.name.toLowerCase() === trimmed.toLowerCase())
    const next = createDraftPlannedExercise({
      name: match ? match.name : trimmed,
      ...(match ? { glossary_id: match.id } : {}),
      sets: 3,
      reps: 5,
      kg: null,
    })
    updateExercises((prev) => [...prev, next])
    setExerciseSearch('')
  }

  function patchExercise(draftKey: string, patch: Partial<PlannedExercise>) {
    updateExercises((prev) =>
      prev.map((item) => {
        if (item.draftKey !== draftKey) return item
        const nextEx: PlannedExercise = { ...item.exercise, ...patch }
        if ('set_plan' in patch && patch.set_plan === undefined) delete nextEx.set_plan
        if (nextEx.reps_max == null) delete nextEx.reps_max
        return { ...item, exercise: nextEx }
      }),
    )
  }

  function moveExercise(draftKey: string, direction: -1 | 1) {
    updateExercises((prev) => {
      const index = prev.findIndex((item) => item.draftKey === draftKey)
      const nextIndex = index + direction
      if (index < 0 || nextIndex < 0 || nextIndex >= prev.length) return prev
      return arrayMove(prev, index, nextIndex)
    })
  }

  function removeExercise(draftKey: string) {
    updateExercises((prev) => prev.filter((item) => item.draftKey !== draftKey))
  }

  function addExerciseAlternative(draftKey: string) {
    updateExercises((prev) =>
      prev.map((item) =>
        item.draftKey === draftKey
          ? { ...item, alternatives: [...item.alternatives, createDraftExerciseAlternative()] }
          : item,
      ),
    )
  }

  function patchExerciseAlternative(
    draftKey: string,
    altDraftKey: string,
    patch: Partial<PlannedExerciseAlternative>,
  ) {
    updateExercises((prev) =>
      prev.map((item) =>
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
    )
  }

  function removeExerciseAlternative(draftKey: string, altDraftKey: string) {
    updateExercises((prev) =>
      prev.map((item) =>
        item.draftKey === draftKey
          ? {
              ...item,
              alternatives: item.alternatives.filter((sub) => sub.draftKey !== altDraftKey),
            }
          : item,
      ),
    )
  }

  return (
    <Stack
      gap="sm"
      p="sm"
      style={{
        background: 'var(--color-background-secondary)',
        border: '0.5px solid var(--color-border-tertiary)',
        borderRadius: 8,
      }}
      data-testid={testIdPrefix}
    >
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <TextInput
          label="Alternative Label"
          size="xs"
          value={alternative.label}
          onChange={(e) => {
            const label = e.currentTarget.value
            onChange((current) => ({ ...current, label }))
          }}
          style={{ flex: 1, minWidth: 0 }}
          disabled={readOnly}
          data-testid={`${testIdPrefix}-label`}
        />
        <ActionIcon
          variant="subtle"
          color="red"
          onClick={onRemove}
          title="Remove day alternative"
          aria-label="Remove day alternative"
          disabled={readOnly}
          style={{ marginBottom: 2 }}
          data-testid={`${testIdPrefix}-remove`}
        >
          <Trash2 size={15} />
        </ActionIcon>
      </Group>

      {showCoachNotes ? (
        <Textarea
          label="Coach Notes"
          size="xs"
          value={alternative.coach_notes}
          onChange={(e) => {
            const coach_notes = e.currentTarget.value
            onChange((current) => ({ ...current, coach_notes }))
          }}
          autosize
          minRows={1}
          maxRows={3}
          disabled={readOnly}
          data-testid={`${testIdPrefix}-coach-notes`}
        />
      ) : (
        !readOnly && (
          <Group gap="xs">
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<Plus size={12} />}
              onClick={() => setCoachNotesOpen(true)}
              data-testid={`${testIdPrefix}-add-coach-notes`}
            >
              Coach note
            </Button>
          </Group>
        )
      )}

      <Stack gap="xs">
        {alternative.planned_exercises.map((item, idx) => (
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
            canMoveUp={idx > 0}
            canMoveDown={idx < alternative.planned_exercises.length - 1}
            readOnly={readOnly}
            sortable={false}
            testIdPrefix={`${testIdPrefix}-ex-${idx}`}
          />
        ))}
      </Stack>

      {!readOnly && (
        <Autocomplete
          value={exerciseSearch}
          onChange={setExerciseSearch}
          data={filteredAutocomplete}
          placeholder="Add exercise to alternative..."
          size="xs"
          onOptionSubmit={addExerciseByName}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && exerciseSearch.trim()) {
              e.preventDefault()
              addExerciseByName(exerciseSearch)
              e.currentTarget.blur()
            }
          }}
          data-testid={`${testIdPrefix}-add-exercise`}
        />
      )}
    </Stack>
  )
}
