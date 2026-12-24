import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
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
import type { GlossaryExercise, LoadType, PlannedExerciseAlternative } from '@powerlifting/types'
import DraftNumberInput from '@/components/sessions/DraftNumberInput'
import { useSettingsStore } from '@/store/settingsStore'
import { hasNonEmptyText } from '@/utils/planAlternatives'
import { changePrescription, prescriptionMode, type PrescriptionMode } from '@/utils/prescriptionUnit'
import { fromDisplayUnit, toDisplayUnit } from '@/utils/units'

function isPositiveInteger(value: number): boolean {
  return value > 0 && Number.isInteger(value)
}

function isNonNegative(value: number): boolean {
  return value >= 0
}

function isValidRpe(value: number): boolean {
  return value >= 1 && value <= 10 && (value * 2) % 1 === 0
}

function isPositivePercent(value: number): boolean {
  return value > 0 && value <= 200
}

function effectiveLoadType(alt: PlannedExerciseAlternative): LoadType {
  if (alt.load_type) return alt.load_type
  if (alt.load_source) return alt.load_source
  if (alt.kg != null) return 'absolute'
  return 'rpe'
}

interface Props {
  alternative: PlannedExerciseAlternative
  glossary: GlossaryExercise[]
  glossaryNames: string[]
  onChange: (patch: Partial<PlannedExerciseAlternative>) => void
  onRemove: () => void
  disabled?: boolean
  nameLabel: string
  testIdPrefix: string
}

export function PlannedExerciseAlternativeFields({
  alternative,
  glossary,
  glossaryNames,
  onChange,
  onRemove,
  disabled,
  nameLabel,
  testIdPrefix,
}: Props) {
  const { unit } = useSettingsStore()
  const displayUnit = unit as 'kg' | 'lb'
  const mode = prescriptionMode(alternative)
  const isTimed = mode === 'minutes' || mode === 'seconds'
  const loadType = effectiveLoadType(alternative)
  const [coachNotesOpen, setCoachNotesOpen] = useState(() => hasNonEmptyText(alternative.coach_notes))
  const [notesVisible, setNotesVisible] = useState(() => hasNonEmptyText(alternative.notes))

  useEffect(() => {
    if (hasNonEmptyText(alternative.coach_notes)) setCoachNotesOpen(true)
  }, [alternative.coach_notes])

  useEffect(() => {
    if (hasNonEmptyText(alternative.notes)) setNotesVisible(true)
  }, [alternative.notes])

  const showCoachNotes = coachNotesOpen || hasNonEmptyText(alternative.coach_notes)
  const showNotes = notesVisible || hasNonEmptyText(alternative.notes)

  const loadTypeOptions = [
    { value: 'rpe', label: 'RPE' },
    { value: 'percentage', label: '%' },
    { value: 'absolute', label: displayUnit },
    { value: 'unresolvable', label: 'N/A' },
    ...(isTimed || loadType === 'duration' ? [{ value: 'duration', label: 'Duration' }] : []),
    { value: 'distance', label: 'Distance' },
  ]

  function handleNameChange(value: string) {
    const match = glossary.find((entry) => entry.name.toLowerCase() === value.toLowerCase())
    onChange({ name: value, glossary_id: match ? match.id : undefined })
  }

  function handleLoadTypeChange(value: string | null) {
    const nextType = (value as LoadType) ?? 'rpe'
    if (nextType === loadType) return
    if (nextType === 'rpe') {
      const target = alternative.rpe_target ?? 8
      onChange({
        load_type: 'rpe',
        load_source: 'rpe',
        rpe_target: target,
        load_value: target,
        kg: null,
      })
      return
    }
    if (nextType === 'absolute') {
      const nextKg = alternative.kg ?? 0
      onChange({
        load_type: 'absolute',
        load_source: 'absolute',
        kg: nextKg,
        load_value: nextKg,
      })
      return
    }
    if (nextType === 'percentage') {
      onChange({
        load_type: 'percentage',
        load_source: alternative.kg != null ? 'percentage' : 'unresolvable',
        load_value: alternative.load_type === 'percentage' ? (alternative.load_value ?? null) : null,
      })
      return
    }
    if (nextType === 'duration') {
      onChange({
        load_type: 'duration',
        load_source: 'duration',
        kg: null,
        load_value: null,
      })
      return
    }
    if (nextType === 'distance') {
      onChange({ load_type: 'distance', load_source: 'distance', kg: null, rpe_target: null })
      return
    }
    onChange({
      load_type: 'unresolvable',
      load_source: 'unresolvable',
      kg: null,
      load_value: null,
    })
  }

  return (
    <Stack gap="xs">
      {(loadType === 'distance' || loadType === 'duration') && (
        <TextInput
          type="number"
          label={`Distance (${unit === 'lb' ? 'mi' : 'km'})`}
          value={alternative.distance_km == null ? '' : unit === 'lb' ? (alternative.distance_km * 0.621371).toFixed(2) : alternative.distance_km}
          onChange={(event) => onChange({ distance_km: event.currentTarget.value === '' ? null : Number(event.currentTarget.value) / (unit === 'lb' ? 0.621371 : 1) })}
          step={0.01}
          disabled={disabled}
        />
      )}
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <Autocomplete
          label={nameLabel}
          value={alternative.name}
          data={glossaryNames}
          onChange={handleNameChange}
          style={{ flex: 1, minWidth: 0 }}
          size="xs"
          disabled={disabled}
          data-testid={`${testIdPrefix}-name`}
        />
        <ActionIcon
          variant="subtle"
          color="red"
          onClick={onRemove}
          title={`Remove ${nameLabel.toLowerCase()}`}
          aria-label={`Remove ${nameLabel.toLowerCase()}`}
          disabled={disabled}
          style={{ marginBottom: 2 }}
          data-testid={`${testIdPrefix}-remove`}
        >
          <Trash2 size={15} />
        </ActionIcon>
      </Group>

      <Group gap="xs" wrap="wrap" align="flex-end">
        <DraftNumberInput
          label="Sets"
          value={alternative.sets}
          onValueChange={(next) => next !== null && onChange({ sets: next })}
          isValid={isPositiveInteger}
          nullable={false}
          commitOnlyValid
          size="xs"
          style={{ flex: '0 1 68px', minWidth: 60 }}
          disabled={disabled}
          data-testid={`${testIdPrefix}-sets`}
        />
        <Stack gap={4} style={{ flex: '1 1 255px', minWidth: 248 }}>
          <Text size="xs" fw={500}>Prescription</Text>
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
                ...changePrescription(alternative, next),
                ...(timed && loadType === 'unresolvable'
                  ? { load_type: 'duration', load_source: 'duration', kg: null, load_value: null }
                  : {}),
                ...(!timed && loadType === 'duration'
                  ? { load_type: 'rpe', load_source: 'rpe', load_value: 8, rpe_target: 8 }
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
                alternative.reps == null && alternative.duration_minutes == null
                  ? null
                  : Number(alternative.reps ?? alternative.duration_minutes)
              }
              isValid={(value) => value > 0 && (mode !== 'reps' || Number.isInteger(value))}
              nullable={false}
              commitOnlyValid
              preservePrecision
              size="xs"
              onValueChange={(value) =>
                value != null &&
                onChange({
                  reps: value,
                  duration_minutes: undefined,
                  rep_unit: mode === 'seconds' ? 'seconds' : mode === 'minutes' ? 'minutes' : 'reps',
                })
              }
              disabled={disabled}
              data-testid={`${testIdPrefix}-reps`}
            />
          ) : (
            <Text size="xs" c="dimmed">As many reps as possible</Text>
          )}
        </Stack>

        <Select
          label="Load Type"
          value={loadType}
          onChange={handleLoadTypeChange}
          data={loadTypeOptions}
          allowDeselect={false}
          size="xs"
          style={{ flex: '0 1 96px', minWidth: 84 }}
          disabled={disabled}
          data-testid={`${testIdPrefix}-load-type`}
        />

        {loadType === 'absolute' && (
          <DraftNumberInput
            label={`Load (${displayUnit})`}
            value={alternative.kg}
            onValueChange={(next) =>
              onChange({
                kg: next,
                load_value: next,
                load_source: 'absolute',
                load_type: 'absolute',
              })
            }
            isValid={isNonNegative}
            toDisplay={(kg) => toDisplayUnit(kg, displayUnit)}
            fromDisplay={(val) => fromDisplayUnit(val, displayUnit)}
            size="xs"
            style={{ flex: '0 1 88px', minWidth: 76 }}
            disabled={disabled}
            data-testid={`${testIdPrefix}-kg`}
          />
        )}

        {loadType === 'percentage' && (
          <>
            <DraftNumberInput
              label="Load (%)"
              value={alternative.load_value ?? null}
              onValueChange={(next) =>
                onChange({
                  load_type: 'percentage',
                  load_value: next,
                })
              }
              isValid={isPositivePercent}
              toDisplay={(val) => (val <= 1 ? Number((val * 100).toFixed(2)) : val)}
              fromDisplay={(val) => (val > 1 ? Number((val / 100).toFixed(4)) : val)}
              preservePrecision
              size="xs"
              style={{ flex: '0 1 84px', minWidth: 74 }}
              disabled={disabled}
              data-testid={`${testIdPrefix}-load-value`}
            />
            {alternative.kg != null && (
              <DraftNumberInput
                label={`Resolved (${displayUnit})`}
                value={alternative.kg}
                onValueChange={(next) =>
                  onChange({
                    kg: next,
                    load_source: next == null ? 'unresolvable' : 'percentage',
                  })
                }
                isValid={isNonNegative}
                toDisplay={(kg) => toDisplayUnit(kg, displayUnit)}
                fromDisplay={(val) => fromDisplayUnit(val, displayUnit)}
                size="xs"
                style={{ flex: '0 1 92px', minWidth: 80 }}
                disabled={disabled}
                data-testid={`${testIdPrefix}-kg`}
              />
            )}
          </>
        )}

        {(loadType === 'rpe' || loadType === 'absolute' || loadType === 'percentage') && (
          <DraftNumberInput
            label={loadType === 'rpe' ? 'RPE Target' : 'RPE Cap'}
            value={alternative.rpe_target ?? null}
            onValueChange={(next) =>
              onChange({
                rpe_target: next,
                ...(loadType === 'rpe' ? { load_value: next } : {}),
              })
            }
            isValid={isValidRpe}
            size="xs"
            style={{ flex: '0 1 84px', minWidth: 74 }}
            disabled={disabled}
            data-testid={`${testIdPrefix}-rpe`}
          />
        )}
      </Group>

      {showNotes && (
        <TextInput
          label="Notes"
          size="xs"
          value={alternative.notes ?? ''}
          onChange={(e) => onChange({ notes: e.currentTarget.value })}
          disabled={disabled}
          data-testid={`${testIdPrefix}-notes`}
        />
      )}

      {showCoachNotes && (
        <Textarea
          label="Coach Notes"
          size="xs"
          value={alternative.coach_notes ?? ''}
          onChange={(e) => onChange({ coach_notes: e.currentTarget.value })}
          autosize
          minRows={1}
          maxRows={3}
          disabled={disabled}
          data-testid={`${testIdPrefix}-coach-notes`}
        />
      )}

      {!showCoachNotes && !disabled && (
        <Group gap="xs" wrap="wrap">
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
      )}
    </Stack>
  )
}
