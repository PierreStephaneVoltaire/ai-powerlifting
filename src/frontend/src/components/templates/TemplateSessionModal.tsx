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
  SimpleGrid,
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
            />

            <Box
              pt="xs"
              mt={4}
              style={{ borderTop: '1px dashed var(--mantine-color-default-border)' }}
            >
              <Group justify="space-between" align="center" mb={substitutions.length > 0 ? 'xs' : 0}>
                <Group gap="xs">
                  <ArrowLeftRight size={14} />
                  <Text size="xs" fw={500} c="dimmed">
                    Exercise Substitutions
                  </Text>
                  {substitutions.length > 0 && (
                    <Badge size="xs" variant="light" color="blue">
                      {substitutions.length}
                    </Badge>
                  )}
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

              {substitutions.length > 0 && (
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
              )}
            </Box>
          </Stack>
        )
      })}

      <Button
        variant="light"
        size="xs"
        leftSection={<Plus size={14} />}
        onClick={() => onChange([...exercises, blankTemplateExercise()])}
        disabled={disabled}
        data-testid={`${testIdPrefix}-add-exercise`}
      >
        Add Exercise
      </Button>
    </Stack>
  )
}

export function TemplateSessionModal({ session, glossary, onSave, onClose, disabled }: Props) {
  const [editing, setEditing] = useState<TemplateSession | null>(null)

  useEffect(() => {
    if (session) {
      setEditing(cloneTemplateSession(session))
    } else {
      setEditing(null)
    }
  }, [session])

  if (!editing) return null

  const glossaryNames = Array.from(new Set(glossary.map((g) => g.name)))
  const dayAlternatives = editing.alternatives ?? []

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
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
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
        </SimpleGrid>

        <Textarea
          label="Coach Notes"
          description="Execution cues and session focus pinned for the athlete separately from session notes"
          placeholder="e.g. Keep main lifts crisp; pause every first rep..."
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

        <Divider />

        <Group justify="space-between" align="center">
          <Group gap="xs">
            <Text fw={500}>Same-Day Workout Alternatives</Text>
            {dayAlternatives.length > 0 && (
              <Badge size="sm" variant="light" color="blue">
                {dayAlternatives.length}
              </Badge>
            )}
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

        {dayAlternatives.length === 0 ? (
          <Text size="xs" c="dimmed">
            Optional full-day backup workouts (e.g. travel day, time-crunched, no rack) the athlete can swap to inline.
          </Text>
        ) : (
          <Stack gap="md">
            {dayAlternatives.map((alt, altIndex) => (
              <Stack
                key={alt.id || altIndex}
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
                    placeholder="e.g. Travel day"
                    value={alt.label}
                    onChange={(e) => updateDayAlternative(altIndex, { label: e.currentTarget.value })}
                    style={{ flex: 1, minWidth: 0 }}
                    disabled={disabled}
                    data-testid={`template-day-alt-${altIndex}-label`}
                  />
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    onClick={() => removeDayAlternative(altIndex)}
                    title="Remove day alternative"
                    aria-label="Remove day alternative"
                    disabled={disabled}
                    style={{ marginBottom: 4 }}
                    data-testid={`template-day-alt-${altIndex}-remove`}
                  >
                    <Trash2 size={16} />
                  </ActionIcon>
                </Group>

                <Textarea
                  label="Coach Notes"
                  placeholder="Execution focus for this alternative workout..."
                  value={alt.coach_notes ?? ''}
                  onChange={(e) =>
                    updateDayAlternative(altIndex, { coach_notes: e.currentTarget.value })
                  }
                  autosize
                  minRows={1}
                  maxRows={3}
                  disabled={disabled}
                  data-testid={`template-day-alt-${altIndex}-coach-notes`}
                />

                <ExerciseListEditor
                  exercises={alt.exercises}
                  glossary={glossary}
                  glossaryNames={glossaryNames}
                  onChange={(exercises) => updateDayAlternative(altIndex, { exercises })}
                  disabled={disabled}
                  testIdPrefix={`template-day-alt-${altIndex}`}
                />
              </Stack>
            ))}
          </Stack>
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
