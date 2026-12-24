import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import {
  ActionIcon,
  Autocomplete,
  Button,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import type { GlossaryExercise, TemplateExerciseAlternative } from '@powerlifting/types'
import DraftNumberInput from '@/components/sessions/DraftNumberInput'
import { hasNonEmptyText } from '@/utils/planAlternatives'
import { changePrescription, prescriptionMode, type PrescriptionMode } from '@/utils/prescriptionUnit'

const LOAD_TYPE_OPTIONS = [
  { value: 'rpe', label: 'RPE' },
  { value: 'percentage', label: '%' },
  { value: 'absolute', label: 'kg' },
  { value: 'unresolvable', label: 'N/A' },
  { value: 'distance', label: 'Distance' },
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
  extraTrigger?: ReactNode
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
  extraTrigger,
}: Props) {
  const mode = prescriptionMode(exercise)
  const isTimed = mode === 'minutes' || mode === 'seconds'
  const [coachNotesOpen, setCoachNotesOpen] = useState(() => hasNonEmptyText(exercise.coach_notes))

  useEffect(() => {
    if (hasNonEmptyText(exercise.coach_notes)) setCoachNotesOpen(true)
  }, [exercise.coach_notes])

  const showCoachNotes = coachNotesOpen || hasNonEmptyText(exercise.coach_notes)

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
                title="Move exercise up"
                aria-label="Move exercise up"
              >
                <ArrowUp size={16} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                onClick={() => onMove(1)}
                disabled={!canMoveDown || disabled}
                title="Move exercise down"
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
            title="Remove exercise"
            aria-label={`Remove ${nameLabel.toLowerCase()}`}
            disabled={disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-remove` : undefined}
          >
            <Trash2 size={16} />
          </ActionIcon>
        </Group>
      </Group>

      <Group gap="xs" wrap="wrap" align="flex-end">
        <TextInput
          type="number"
          label="Sets"
          value={exercise.sets}
          onChange={(e) => onChange({ sets: Number(e.currentTarget.value) || 1 })}
          style={{ flex: '0 1 72px', minWidth: 64 }}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-sets` : undefined}
        />
        <Stack gap={4} style={{ flex: '1 1 255px', minWidth: 248 }}>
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
            <Text size="sm">As many reps as possible</Text>
          )}
        </Stack>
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
          style={{ flex: '0 1 100px', minWidth: 88 }}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-load-type` : undefined}
        />
        {(exercise.load_type === 'distance' || exercise.load_type === 'duration' || isTimed) && (
          <TextInput
            type="number"
            label="Distance (km)"
            value={exercise.distance_km ?? ''}
            onChange={(event) => onChange({ distance_km: event.currentTarget.value === '' ? null : Number(event.currentTarget.value) })}
            step={0.01}
            style={{ flex: '0 1 92px', minWidth: 80 }}
            disabled={disabled}
          />
        )}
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
            style={{ flex: '0 1 92px', minWidth: 80 }}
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
            style={{ flex: '0 1 92px', minWidth: 80 }}
            disabled={disabled}
            data-testid={testIdPrefix ? `${testIdPrefix}-load-value` : undefined}
          />
        )}
      </Group>

      <TextInput
        label="Notes"
        value={exercise.notes ?? ''}
        onChange={(e) => onChange({ notes: e.currentTarget.value })}
        disabled={disabled}
        data-testid={testIdPrefix ? `${testIdPrefix}-notes` : undefined}
      />

      {showCoachNotes && (
        <Textarea
          label="Coach Notes"
          value={exercise.coach_notes ?? ''}
          onChange={(e) => onChange({ coach_notes: e.currentTarget.value })}
          autosize
          minRows={1}
          maxRows={3}
          disabled={disabled}
          data-testid={testIdPrefix ? `${testIdPrefix}-coach-notes` : undefined}
        />
      )}

      {(!showCoachNotes || extraTrigger) && (
        <Group gap="xs" wrap="wrap">
          {!showCoachNotes && (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<Plus size={12} />}
              onClick={() => setCoachNotesOpen(true)}
              disabled={disabled}
              data-testid={testIdPrefix ? `${testIdPrefix}-add-coach-notes` : undefined}
            >
              Coach note
            </Button>
          )}
          {extraTrigger}
        </Group>
      )}
    </Stack>
  )
}
