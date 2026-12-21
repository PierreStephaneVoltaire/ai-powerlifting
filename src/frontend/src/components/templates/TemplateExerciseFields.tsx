import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import {
  ActionIcon,
  Autocomplete,
  Group,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import type { GlossaryExercise, TemplateExerciseAlternative } from '@powerlifting/types'
import DraftNumberInput from '@/components/sessions/DraftNumberInput'
import { changePrescription, prescriptionMode, type PrescriptionMode } from '@/utils/prescriptionUnit'

const LOAD_TYPE_OPTIONS = [
  { value: 'rpe', label: 'RPE' },
  { value: 'percentage', label: '%' },
  { value: 'absolute', label: 'kg' },
  { value: 'unresolvable', label: 'N/A' },
]

interface Props {
  exercise: TemplateExerciseAlternative
  glossary: GlossaryExercise[]
  glossaryNames: string[]
  onChange: (patch: Partial<TemplateExerciseAlternative>) => void
  onRemove: () => void
  onMove?: (direction: -1 | 1) => void
  canMoveUp?: boolean
  canMoveDown?: boolean
  disabled?: boolean
  nameLabel?: string
  testIdPrefix?: string
}

export function TemplateExerciseFields({
  exercise,
  glossary,
  glossaryNames,
  onChange,
  onRemove,
  onMove,
  canMoveUp,
  canMoveDown,
  disabled,
  nameLabel = 'Exercise',
  testIdPrefix,
}: Props) {
  const mode = prescriptionMode(exercise)
  const isTimed = mode === 'minutes' || mode === 'seconds'

  function handleNameChange(value: string) {
    const match = glossary.find((entry) => entry.name === value)
    onChange({ name: value, glossary_id: match ? match.id : undefined })
  }

  return (
    <Stack gap="xs">
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <Autocomplete
          label={nameLabel}
          value={exercise.name}
          data={glossaryNames}
          onChange={handleNameChange}
          style={{ flex: 1, minWidth: 0 }}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-name` : undefined}
        />
        <Group gap={2} wrap="nowrap" style={{ marginBottom: 1 }}>
          {onMove && (
            <>
              <ActionIcon
                variant="subtle"
                onClick={() => onMove(-1)}
                disabled={!canMoveUp || disabled}
                title="Move up"
                aria-label="Move exercise up"
              >
                <ArrowUp size={16} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                onClick={() => onMove(1)}
                disabled={!canMoveDown || disabled}
                title="Move down"
                aria-label="Move exercise down"
              >
                <ArrowDown size={16} />
              </ActionIcon>
            </>
          )}
          <ActionIcon
            variant="subtle"
            color="red"
            onClick={onRemove}
            title="Remove"
            aria-label={`Remove ${nameLabel.toLowerCase()}`}
            disabled={disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-remove` : undefined}
          >
            <Trash2 size={16} />
          </ActionIcon>
        </Group>
      </Group>

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Stack gap={4}>
          <Text size="sm" fw={500}>Prescription</Text>
          <SegmentedControl
            value={mode}
            data={[
              { label: 'Reps', value: 'reps' },
              { label: 'AMRAP', value: 'amrap' },
              { label: 'Minutes', value: 'minutes' },
              { label: 'Seconds', value: 'seconds' },
            ]}
            onChange={(value) => {
              const next = value as PrescriptionMode
              const timed = next === 'minutes' || next === 'seconds'
              onChange({
                ...changePrescription(exercise, next),
                ...(timed && exercise.load_type === 'unresolvable' ? { load_type: 'duration' } : {}),
                ...(!timed && exercise.load_type === 'duration'
                  ? { load_type: 'rpe', load_value: 8, rpe_target: 8 }
                  : {}),
              })
            }}
            disabled={disabled}
            size="xs"
            fullWidth
          />
        </Stack>

        <SimpleGrid cols={2} spacing="xs">
          <TextInput
            type="number"
            label="Sets"
            value={exercise.sets}
            onChange={(e) => onChange({ sets: Number(e.currentTarget.value) || 1 })}
            disabled={disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-sets` : undefined}
          />
          {mode !== 'amrap' ? (
            <DraftNumberInput
              label={mode === 'reps' ? 'Reps' : mode === 'minutes' ? 'Minutes' : 'Seconds'}
              value={
                exercise.reps == null && exercise.duration_minutes == null
                  ? null
                  : Number(exercise.reps ?? exercise.duration_minutes)
              }
              isValid={(value) => value > 0 && (mode !== 'reps' || Number.isInteger(value))}
              nullable={false}
              commitOnlyValid
              preservePrecision
              onValueChange={(value) =>
                value != null &&
                onChange({
                  reps: value,
                  duration_minutes: undefined,
                  rep_unit: mode === 'seconds' ? 'seconds' : mode === 'minutes' ? 'minutes' : 'reps',
                })
              }
              disabled={disabled}
              data-testid={testIdPrefix ? `${testIdPrefix}-reps` : undefined}
            />
          ) : (
            <Stack gap={4} justify="flex-end">
              <Text size="xs" c="dimmed" pb={8}>As many reps as possible</Text>
            </Stack>
          )}
        </SimpleGrid>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
        <Select
          label="Load Type"
          value={exercise.load_type}
          onChange={(v) => {
            const nextType = (v as TemplateExerciseAlternative['load_type']) ?? 'rpe'
            const target = nextType === 'rpe' ? exercise.rpe_target ?? 8 : exercise.rpe_target ?? null
            onChange({
              load_type: nextType,
              rpe_target: target,
              load_value:
                nextType === 'rpe'
                  ? target
                  : nextType === exercise.load_type
                    ? exercise.load_value
                    : null,
            })
          }}
          data={isTimed ? [...LOAD_TYPE_OPTIONS, { value: 'duration', label: 'Duration' }] : LOAD_TYPE_OPTIONS}
          allowDeselect={false}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-load-type` : undefined}
        />
        {(exercise.load_type === 'rpe' ||
          exercise.load_type === 'absolute' ||
          exercise.load_type === 'percentage') && (
          <TextInput
            type="number"
            label={exercise.load_type === 'rpe' ? 'RPE Target' : 'RPE Cap'}
            value={exercise.rpe_target ?? ''}
            onChange={(e) => {
              const rpe = e.currentTarget.value === '' ? null : Number(e.currentTarget.value)
              onChange({
                rpe_target: rpe,
                ...(exercise.load_type === 'rpe' ? { load_value: rpe } : {}),
              })
            }}
            step={0.5}
            disabled={disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-rpe` : undefined}
          />
        )}
        {(exercise.load_type === 'absolute' || exercise.load_type === 'percentage') && (
          <TextInput
            type="number"
            label={exercise.load_type === 'absolute' ? 'Load (kg)' : 'Load (%)'}
            value={exercise.load_value ?? ''}
            onChange={(e) =>
              onChange({
                load_value: e.currentTarget.value === '' ? null : Number(e.currentTarget.value),
              })
            }
            disabled={disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-load-value` : undefined}
          />
        )}
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Textarea
          label="Coach Notes"
          placeholder="Execution cue or focus..."
          value={exercise.coach_notes ?? ''}
          onChange={(e) => onChange({ coach_notes: e.currentTarget.value })}
          autosize
          minRows={1}
          maxRows={3}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-coach-notes` : undefined}
        />
        <Textarea
          label="Notes"
          placeholder="Athlete / general notes..."
          value={exercise.notes ?? ''}
          onChange={(e) => onChange({ notes: e.currentTarget.value })}
          autosize
          minRows={1}
          maxRows={3}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-notes` : undefined}
        />
      </SimpleGrid>
    </Stack>
  )
}
