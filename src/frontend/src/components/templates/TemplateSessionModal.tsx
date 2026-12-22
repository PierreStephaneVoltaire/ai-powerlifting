import { useEffect, useState } from 'react'
import { ArrowLeftRight, Plus, Trash2 } from 'lucide-react'
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import type {
  GlossaryExercise,
  TemplateExercise,
  TemplateExerciseAlternative,
  TemplateSession,
  TemplateSessionAlternative,
} from '@powerlifting/types'
import {
  blankTemplateDayAlternative,
  blankTemplateExercise,
  blankTemplateExerciseAlternative,
  cloneTemplateSession,
  hasNonEmptyText,
  prepareTemplateSessionForSave,
} from '@/utils/planAlternatives'
import { TemplateExerciseFields } from './TemplateExerciseFields'

interface Props {
  session: TemplateSession | null
  glossary: GlossaryExercise[]
  onSave: (session: TemplateSession) => void
  onClose: () => void
  disabled?: boolean
}

interface ExerciseListEditorProps {
  exercises: TemplateExercise[]
  glossary: GlossaryExercise[]
  glossaryNames: string[]
  onChange: (exercises: TemplateExercise[]) => void
  disabled?: boolean
  testIdPrefix: string
}

function ExerciseListEditor({
  exercises,
  glossary,
  glossaryNames,
  onChange,
  disabled,
  testIdPrefix,
}: ExerciseListEditorProps) {
  function updateExercise(index: number, patch: Partial<TemplateExercise>) {
    onChange(exercises.map((ex, i) => (i === index ? { ...ex, ...patch } : ex)))
  }

  function removeExercise(index: number) {
    onChange(exercises.filter((_, i) => i !== index))
  }

  function moveExercise(index: number, direction: -1 | 1) {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= exercises.length) return
    const next = [...exercises]
    const [moved] = next.splice(index, 1)
    next.splice(nextIndex, 0, moved)
    onChange(next)
  }

  function addSubstitution(index: number) {
    const current = exercises[index]
    if (!current) return
    const alternatives = [...(current.alternatives ?? []), blankTemplateExerciseAlternative()]
    updateExercise(index, { alternatives })
  }

  function updateSubstitution(
    exerciseIndex: number,
    altIndex: number,
    patch: Partial<TemplateExerciseAlternative>,
  ) {
    const current = exercises[exerciseIndex]
    if (!current) return
    const alternatives = (current.alternatives ?? []).map((alt, idx) =>
      idx === altIndex ? { ...alt, ...patch } : alt,
    )
    updateExercise(exerciseIndex, { alternatives })
  }

  function removeSubstitution(exerciseIndex: number, altIndex: number) {
    const current = exercises[exerciseIndex]
    if (!current) return
    const alternatives = (current.alternatives ?? []).filter((_, idx) => idx !== altIndex)
    updateExercise(exerciseIndex, { alternatives })
  }

  return (
    <Stack gap="sm">
      {exercises.map((ex, i) => {
        const substitutions = ex.alternatives ?? []
        const addSubTrigger =
          substitutions.length === 0 ? (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<Plus size={12} />}
              onClick={() => addSubstitution(i)}
              disabled={disabled}
              data-testid={`${testIdPrefix}-ex-${i}-add-sub`}
            >
              Substitution
            </Button>
          ) : undefined

        return (
          <Stack
            key={i}
            gap="xs"
            style={{
              border: '1px solid var(--mantine-color-default-border)',
              borderRadius: 8,
              padding: 12,
            }}
            data-testid={`${testIdPrefix}-ex-${i}`}
          >
            <TemplateExerciseFields
              exercise={ex}
              glossary={glossary}
              glossaryNames={glossaryNames}
              onChange={(patch) => updateExercise(i, patch)}
              onRemove={() => removeExercise(i)}
              onMove={(direction) => moveExercise(i, direction)}
              canMoveUp={i > 0}
              canMoveDown={i < exercises.length - 1}
              disabled={disabled}
              testIdPrefix={`${testIdPrefix}-ex-${i}`}
              extraTrigger={addSubTrigger}
            />

            {substitutions.length > 0 && (
              <Box
                pt="xs"
                mt={4}
                style={{ borderTop: '1px dashed var(--mantine-color-default-border)' }}
              >
                <Group justify="space-between" align="center" mb="xs">
                  <Group gap="xs">
                    <ArrowLeftRight size={14} />
                    <Text size="xs" fw={500} c="dimmed">
                      Substitutions
                    </Text>
                    <Badge size="xs" variant="light" color="blue">
                      {substitutions.length}
                    </Badge>
                  </Group>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    leftSection={<Plus size={12} />}
                    onClick={() => addSubstitution(i)}
                    disabled={disabled}
                    data-testid={`${testIdPrefix}-ex-${i}-add-sub`}
                  >
                    Add Substitution
                  </Button>
                </Group>

                <Stack gap="xs">
                  {substitutions.map((sub, subIdx) => (
                    <Box
                      key={subIdx}
                      p="xs"
                      style={{
                        background: 'var(--color-background-secondary)',
                        border: '1px solid var(--mantine-color-default-border)',
                        borderRadius: 6,
                      }}
                      data-testid={`${testIdPrefix}-ex-${i}-sub-${subIdx}`}
                    >
                      <TemplateExerciseFields
                        exercise={sub}
                        glossary={glossary}
                        glossaryNames={glossaryNames}
                        onChange={(patch) => updateSubstitution(i, subIdx, patch)}
                        onRemove={() => removeSubstitution(i, subIdx)}
                        disabled={disabled}
                        nameLabel={`Substitution ${subIdx + 1}`}
                        testIdPrefix={`${testIdPrefix}-ex-${i}-sub-${subIdx}`}
                      />
                    </Box>
                  ))}
                </Stack>
              </Box>
            )}
          </Stack>
        )
      })}

      <Button
        variant="light"
        onClick={() => onChange([...exercises, blankTemplateExercise()])}
        disabled={disabled}
        data-testid={`${testIdPrefix}-add-exercise`}
      >
        Add Exercise
      </Button>
    </Stack>
  )
}

interface DayAlternativeCardProps {
  alt: TemplateSessionAlternative
  altIndex: number
  glossary: GlossaryExercise[]
  glossaryNames: string[]
  onUpdate: (patch: Partial<TemplateSessionAlternative>) => void
  onRemove: () => void
  disabled?: boolean
}

function DayAlternativeCard({
  alt,
  altIndex,
  glossary,
  glossaryNames,
  onUpdate,
  onRemove,
  disabled,
}: DayAlternativeCardProps) {
  const [coachNotesOpen, setCoachNotesOpen] = useState(() => hasNonEmptyText(alt.coach_notes))

  useEffect(() => {
    if (hasNonEmptyText(alt.coach_notes)) setCoachNotesOpen(true)
  }, [alt.coach_notes])

  const showCoachNotes = coachNotesOpen || hasNonEmptyText(alt.coach_notes)

  return (
    <Stack
      gap="sm"
      p="sm"
      style={{
        background: 'var(--color-background-secondary)',
        border: '1px solid var(--mantine-color-default-border)',
        borderRadius: 8,
      }}
      data-testid={`template-day-alt-${altIndex}`}
    >
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <TextInput
          label="Alternative Label"
          value={alt.label}
          onChange={(e) => onUpdate({ label: e.currentTarget.value })}
          style={{ flex: 1, minWidth: 0 }}
          disabled={disabled}
          data-testid={`template-day-alt-${altIndex}-label`}
        />
        <ActionIcon
          variant="subtle"
          color="red"
          onClick={onRemove}
          title="Remove day alternative"
          aria-label="Remove day alternative"
          disabled={disabled}
          style={{ marginBottom: 4 }}
          data-testid={`template-day-alt-${altIndex}-remove`}
        >
          <Trash2 size={16} />
        </ActionIcon>
      </Group>

      {showCoachNotes ? (
        <Textarea
          label="Coach Notes"
          value={alt.coach_notes ?? ''}
          onChange={(e) => onUpdate({ coach_notes: e.currentTarget.value })}
          autosize
          minRows={1}
          maxRows={3}
          disabled={disabled}
          data-testid={`template-day-alt-${altIndex}-coach-notes`}
        />
      ) : (
        <Group gap="xs">
          <Button
            size="compact-xs"
            variant="subtle"
            leftSection={<Plus size={12} />}
            onClick={() => setCoachNotesOpen(true)}
            disabled={disabled}
            data-testid={`template-day-alt-${altIndex}-add-coach-notes`}
          >
            Coach note
          </Button>
        </Group>
      )}

      <ExerciseListEditor
        exercises={alt.exercises}
        glossary={glossary}
        glossaryNames={glossaryNames}
        onChange={(exercises) => onUpdate({ exercises })}
        disabled={disabled}
        testIdPrefix={`template-day-alt-${altIndex}`}
      />
    </Stack>
  )
}

export function TemplateSessionModal({ session, glossary, onSave, onClose, disabled }: Props) {
  const [editing, setEditing] = useState<TemplateSession | null>(null)
  const [sessionCoachNotesOpen, setSessionCoachNotesOpen] = useState(false)

  useEffect(() => {
    if (session) {
      const cloned = cloneTemplateSession(session)
      setEditing(cloned)
      setSessionCoachNotesOpen(hasNonEmptyText(cloned.coach_notes))
    } else {
      setEditing(null)
      setSessionCoachNotesOpen(false)
    }
  }, [session])

  if (!editing) return null

  const glossaryNames = Array.from(new Set(glossary.map((g) => g.name)))
  const dayAlternatives = editing.alternatives ?? []
  const showSessionCoachNotes = sessionCoachNotesOpen || hasNonEmptyText(editing.coach_notes)

  function addDayAlternative() {
    setEditing((current) => {
      if (!current) return current
      const nextAlternatives = [
        ...(current.alternatives ?? []),
        blankTemplateDayAlternative((current.alternatives ?? []).length),
      ]
      return { ...current, alternatives: nextAlternatives }
    })
  }

  function updateDayAlternative(index: number, patch: Partial<TemplateSessionAlternative>) {
    setEditing((current) => {
      if (!current) return current
      const alternatives = (current.alternatives ?? []).map((alt, idx) =>
        idx === index ? { ...alt, ...patch } : alt,
      )
      return { ...current, alternatives }
    })
  }

  function removeDayAlternative(index: number) {
    setEditing((current) => {
      if (!current) return current
      const alternatives = (current.alternatives ?? []).filter((_, idx) => idx !== index)
      return { ...current, alternatives }
    })
  }

  function handleSave() {
    if (editing) onSave(prepareTemplateSessionForSave(editing))
  }

  return (
    <Modal
      opened={session !== null}
      onClose={onClose}
      title="Edit Session"
      centered
      size="lg"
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
      <Stack gap="md">
        <TextInput
          label="Label"
          value={editing.label}
          onChange={(e) => {
            const raw = e.currentTarget.value
            setEditing((s) => (s ? { ...s, label: raw } : s))
          }}
          disabled={disabled}
          data-testid="template-session-label"
        />
        <Group gap="xs" grow>
          <TextInput
            type="number"
            label="Week Number"
            value={editing.week_number}
            onChange={(e) => {
              const raw = e.currentTarget.value
              setEditing((s) => (s ? { ...s, week_number: Number(raw) || 1 } : s))
            }}
            disabled={disabled}
          />
          <TextInput
            label="Day of Week"
            value={editing.day_of_week}
            onChange={(e) => {
              const raw = e.currentTarget.value
              setEditing((s) => (s ? { ...s, day_of_week: raw } : s))
            }}
            disabled={disabled}
          />
          <TextInput
            type="number"
            label="Day Index"
            value={editing.day_index}
            onChange={(e) => {
              const raw = e.currentTarget.value
              setEditing((s) => (s ? { ...s, day_index: Number(raw) } : s))
            }}
            disabled={disabled}
          />
        </Group>

        {showSessionCoachNotes && (
          <Textarea
            label="Coach Notes"
            value={editing.coach_notes ?? ''}
            onChange={(e) => {
              const raw = e.currentTarget.value
              setEditing((s) => (s ? { ...s, coach_notes: raw } : s))
            }}
            autosize
            minRows={2}
            maxRows={4}
            disabled={disabled}
            data-testid="template-session-coach-notes"
          />
        )}

        <Divider />

        <Text fw={500}>Exercises</Text>

        <ExerciseListEditor
          exercises={editing.exercises}
          glossary={glossary}
          glossaryNames={glossaryNames}
          onChange={(exercises) => setEditing((s) => (s ? { ...s, exercises } : s))}
          disabled={disabled}
          testIdPrefix="template-primary"
        />

        {(!showSessionCoachNotes || dayAlternatives.length === 0) && (
          <Group gap="xs" wrap="wrap">
            {!showSessionCoachNotes && (
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<Plus size={12} />}
                onClick={() => setSessionCoachNotesOpen(true)}
                disabled={disabled}
                data-testid="template-session-add-coach-notes"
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
                disabled={disabled}
                data-testid="template-add-day-alt"
              >
                Day alternative
              </Button>
            )}
          </Group>
        )}

        {dayAlternatives.length > 0 && (
          <>
            <Divider />

            <Group justify="space-between" align="center">
              <Group gap="xs">
                <Text fw={500}>Same-Day Workout Alternatives</Text>
                <Badge size="sm" variant="light" color="blue">
                  {dayAlternatives.length}
                </Badge>
              </Group>
              <Button
                size="xs"
                variant="light"
                leftSection={<Plus size={14} />}
                onClick={addDayAlternative}
                disabled={disabled}
                data-testid="template-add-day-alt"
              >
                Add Day Alternative
              </Button>
            </Group>

            <Stack gap="md">
              {dayAlternatives.map((alt, altIndex) => (
                <DayAlternativeCard
                  key={alt.id || altIndex}
                  alt={alt}
                  altIndex={altIndex}
                  glossary={glossary}
                  glossaryNames={glossaryNames}
                  onUpdate={(patch) => updateDayAlternative(altIndex, patch)}
                  onRemove={() => removeDayAlternative(altIndex)}
                  disabled={disabled}
                />
              ))}
            </Stack>
          </>
        )}

        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={disabled} data-testid="template-session-save">
            Save Session
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
