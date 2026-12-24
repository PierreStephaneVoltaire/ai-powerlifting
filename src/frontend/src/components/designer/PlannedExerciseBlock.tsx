import { useEffect, useState } from 'react'
import { ArrowDown, ArrowLeftRight, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react'
import {
  Badge,
  Box,
  Button,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type {
  GlossaryExercise,
  PlannedExercise,
  PlannedExerciseAlternative,
  PlannedSet,
} from '@powerlifting/types'
import { LoadTypeBadge } from '@/components/shared/LoadTypeBadge'
import DraftNumberInput from '@/components/sessions/DraftNumberInput'
import { useSettingsStore } from '@/store/settingsStore'
import { hasNonEmptyText } from '@/utils/planAlternatives'
import { hasRepRange, plannedSets } from '@/utils/plannedPrescription'
import { fromDisplayUnit, toDisplayUnit } from '@/utils/units'
import type { DraftPlannedExercise } from '@/utils/designerSessionPlan'
import { PlannedExerciseAlternativeFields } from './PlannedExerciseAlternativeFields'

type DesignLayout = 'straight' | 'per-set'
type RepsMode = 'fixed' | 'range'

function isPositiveInteger(value: number): boolean {
  return value > 0 && Number.isInteger(value)
}

function isNonNegative(value: number): boolean {
  return value >= 0
}

function isValidRpe(value: number): boolean {
  return value >= 1 && value <= 10 && (value * 2) % 1 === 0
}

function withTopLevelFromPlan(plan: PlannedSet[]): Partial<PlannedExercise> {
  const first = plan[0]
  return {
    set_plan: plan,
    sets: plan.length,
    reps: first?.reps ?? null,
    reps_max: first?.reps_max ?? null,
    kg: first?.kg ?? null,
    rpe_target: first?.rpe_target ?? null,
  }
}

function formatUnresolvedPercent(loadValue: number): string {
  const pct = loadValue <= 1 ? loadValue * 100 : loadValue
  return `${Number(pct.toFixed(1))}%`
}

interface Props {
  item: DraftPlannedExercise
  glossary: GlossaryExercise[]
  glossaryNames: string[]
  onRemove: (draftKey: string) => void
  onPatch: (draftKey: string, patch: Partial<PlannedExercise>) => void
  onMoveUp: (draftKey: string) => void
  onMoveDown: (draftKey: string) => void
  onAddAlternative: (draftKey: string) => void
  onPatchAlternative: (
    draftKey: string,
    altDraftKey: string,
    patch: Partial<PlannedExerciseAlternative>,
  ) => void
  onRemoveAlternative: (draftKey: string, altDraftKey: string) => void
  canMoveUp: boolean
  canMoveDown: boolean
  readOnly?: boolean
  sortable?: boolean
  testIdPrefix: string
}

export function PlannedExerciseBlock({
  item,
  glossary,
  glossaryNames,
  onRemove,
  onPatch,
  onMoveUp,
  onMoveDown,
  onAddAlternative,
  onPatchAlternative,
  onRemoveAlternative,
  canMoveUp,
  canMoveDown,
  readOnly = false,
  sortable = true,
  testIdPrefix,
}: Props) {
  const ex = item.exercise
  const { unit } = useSettingsStore()
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.draftKey, disabled: readOnly || !sortable })

  const [layout, setLayout] = useState<DesignLayout>(() => (ex.set_plan?.length ? 'per-set' : 'straight'))
  const [repsMode, setRepsMode] = useState<RepsMode>(() => (hasRepRange(ex) ? 'range' : 'fixed'))
  const [coachNotesOpen, setCoachNotesOpen] = useState(() => hasNonEmptyText(ex.coach_notes))
  const [notesVisible, setNotesVisible] = useState(() => hasNonEmptyText(ex.notes))

  useEffect(() => {
    if (hasNonEmptyText(ex.coach_notes)) setCoachNotesOpen(true)
  }, [ex.coach_notes])

  useEffect(() => {
    if (hasNonEmptyText(ex.notes)) setNotesVisible(true)
  }, [ex.notes])

  const showCoachNotes = coachNotesOpen || hasNonEmptyText(ex.coach_notes)
  const showNotes = notesVisible || hasNonEmptyText(ex.notes)
  const substitutions = item.alternatives

  const style = {
    transform: sortable ? CSS.Transform.toString(transform) : undefined,
    transition: sortable ? transition : undefined,
    zIndex: isDragging ? 1000 : undefined,
    opacity: isDragging ? 0.5 : 1,
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'stretch',
  }

  const displayUnit = unit as 'kg' | 'lb'
  const toDisplay = (kg: number) => toDisplayUnit(kg, displayUnit)
  const fromDisplay = (value: number) => fromDisplayUnit(value, displayUnit)
  const plan = ex.set_plan ?? []
  const baseSet: PlannedSet = {
    reps: ex.reps,
    reps_max: ex.reps_max ?? null,
    kg: ex.kg,
    rpe_target: ex.rpe_target ?? null,
  }

  const changeLayout = (next: DesignLayout) => {
    setLayout(next)
    if (next === 'per-set') {
      const seed = plannedSets(ex)
      onPatch(item.draftKey, withTopLevelFromPlan(seed.length ? seed : [baseSet]))
    } else {
      onPatch(item.draftKey, { ...(plan[0] ?? baseSet), set_plan: undefined })
    }
  }

  const changeRepsMode = (next: RepsMode) => {
    setRepsMode(next)
    const repsMaxFor = (reps: number | null) => (next === 'range' ? reps : null)
    onPatch(item.draftKey, {
      reps_max: repsMaxFor(ex.reps),
      ...(plan.length
        ? { set_plan: plan.map((set) => ({ ...set, reps_max: repsMaxFor(set.reps) })) }
        : {}),
    })
  }

  const resizePlan = (count: number) => {
    const next = Array.from({ length: count }, (_, i) => plan[i] ?? plan[plan.length - 1] ?? baseSet)
    onPatch(item.draftKey, withTopLevelFromPlan(next))
  }

  const updateSet = (index: number, patch: Partial<PlannedSet>) => {
    onPatch(
      item.draftKey,
      withTopLevelFromPlan(plan.map((set, i) => (i === index ? { ...set, ...patch } : set))),
    )
  }

  const renderReps = (
    reps: number | null | undefined,
    repsMax: number | null | undefined,
    onChange: (patch: { reps?: number; reps_max?: number | null }) => void,
    label: string,
  ) =>
    repsMode === 'range' ? (
      <Group gap={4} wrap="nowrap">
        <DraftNumberInput
          value={reps}
          onValueChange={(next) => next !== null && onChange({ reps: next })}
          isValid={isPositiveInteger}
          nullable={false}
          commitOnlyValid
          size="xs"
          w={48}
          placeholder="Min"
          disabled={readOnly}
          aria-label={`${label} minimum reps`}
        />
        <span className="if-designer-at">–</span>
        <DraftNumberInput
          value={repsMax}
          onValueChange={(next) => onChange({ reps_max: next })}
          isValid={(value) => isPositiveInteger(value) && value >= (reps ?? 0)}
          size="xs"
          w={48}
          placeholder="Max"
          disabled={readOnly}
          aria-label={`${label} maximum reps`}
        />
      </Group>
    ) : (
      <DraftNumberInput
        value={reps}
        onValueChange={(next) => next !== null && onChange({ reps: next })}
        isValid={
          ex.rep_unit === 'minutes' || ex.rep_unit === 'seconds'
            ? (value) => value > 0
            : isPositiveInteger
        }
        nullable={false}
        commitOnlyValid
        size="xs"
        w={48}
        placeholder={ex.rep_unit === 'minutes' ? 'min' : ex.rep_unit === 'seconds' ? 'sec' : 'Reps'}
        disabled={readOnly}
        aria-label={`${label} ${ex.rep_unit === 'minutes' ? 'minutes' : ex.rep_unit === 'seconds' ? 'seconds' : 'reps'}`}
      />
    )

  const renderLoad = (
    kg: number | null,
    rpeTarget: number | null | undefined,
    onChange: (patch: { kg?: number | null; rpe_target?: number | null }) => void,
    label: string,
  ) => {
    if (ex.load_source === 'unresolvable' && ex.load_type === 'percentage' && ex.load_value != null) {
      return (
        <span className="if-designer-at" data-testid={`${testIdPrefix}-unresolved-pct`}>
          {formatUnresolvedPercent(ex.load_value)}
        </span>
      )
    }
    if (ex.load_source === 'duration' || ex.load_source === 'unresolvable') {
      return <span className="if-designer-at">—</span>
    }
    if (ex.load_source === 'rpe') {
      return (
        <DraftNumberInput
          value={rpeTarget}
          onValueChange={(next) => onChange({ rpe_target: next })}
          isValid={isValidRpe}
          size="xs"
          w={60}
          placeholder="RPE"
          disabled={readOnly}
          aria-label={`${label} RPE`}
        />
      )
    }
    return (
      <Group gap={4} wrap="nowrap">
        {ex.load_source === 'percentage' && <span className="if-designer-at">~</span>}
        <DraftNumberInput
          value={kg}
          onValueChange={(next) => onChange({ kg: next })}
          isValid={isNonNegative}
          toDisplay={toDisplay}
          fromDisplay={fromDisplay}
          size="xs"
          w={64}
          placeholder={unit}
          disabled={readOnly}
          aria-label={`${label} weight`}
        />
      </Group>
    )
  }

  const setsInput = (
    <DraftNumberInput
      value={layout === 'per-set' ? plan.length : ex.sets}
      onValueChange={(next) =>
        next !== null &&
        (layout === 'per-set' ? resizePlan(next) : onPatch(item.draftKey, { sets: next }))
      }
      isValid={isPositiveInteger}
      nullable={false}
      commitOnlyValid
      size="xs"
      w={48}
      placeholder="Sets"
      disabled={readOnly}
      aria-label={`${ex.name} sets`}
    />
  )

  return (
    <div
      ref={sortable ? setNodeRef : undefined}
      style={style}
      className="if-designer-ex-block"
      data-testid={testIdPrefix}
    >
      <Group gap={8} wrap="nowrap">
        {sortable && (
          <span
            {...(readOnly ? {} : { ...attributes, ...listeners })}
            className="if-designer-drag-handle"
          >
            <GripVertical size={16} />
          </span>
        )}
        <span className="if-designer-ex-block-name">{ex.name}</span>
        {ex.load_source && <LoadTypeBadge source={ex.load_source} />}
        <button
          className="if-designer-icon-btn"
          type="button"
          onClick={() => onMoveUp(item.draftKey)}
          disabled={!canMoveUp || readOnly}
          title="Move exercise up"
          aria-label="Move exercise up"
        >
          <ArrowUp size={13} />
        </button>
        <button
          className="if-designer-icon-btn"
          type="button"
          onClick={() => onMoveDown(item.draftKey)}
          disabled={!canMoveDown || readOnly}
          title="Move exercise down"
          aria-label="Move exercise down"
        >
          <ArrowDown size={13} />
        </button>
        <button
          className="if-designer-icon-btn if-designer-icon-btn-danger"
          type="button"
          onClick={() => onRemove(item.draftKey)}
          title="Remove exercise"
          aria-label="Remove exercise"
          disabled={readOnly}
          data-testid={`${testIdPrefix}-remove`}
        >
          <Trash2 size={13} />
        </button>
      </Group>

      <Group gap="xs" wrap="wrap">
        <SegmentedControl
          size="xs"
          value={layout}
          onChange={(next) => changeLayout(next as DesignLayout)}
          data={[
            { label: 'Straight sets', value: 'straight' },
            { label: 'Per set', value: 'per-set' },
          ]}
          disabled={readOnly}
        />
        <SegmentedControl
          size="xs"
          value={
            ex.rep_mode === 'amrap'
              ? 'amrap'
              : ex.rep_unit ?? (ex.duration_minutes != null ? 'minutes' : 'reps')
          }
          onChange={(value) => {
            const timed = value === 'minutes' || value === 'seconds'
            const oldUnit = ex.rep_unit ?? (ex.duration_minutes != null ? 'minutes' : 'reps')
            const oldAmount = ex.rep_unit ? ex.reps : ex.duration_minutes ?? ex.reps
            const amount =
              timed && (oldUnit === 'minutes' || oldUnit === 'seconds') && oldUnit !== value
                ? value === 'seconds'
                  ? (oldAmount ?? 1) * 60
                  : (oldAmount ?? 1) / 60
                : oldAmount ?? (timed ? 15 : 1)
            const patch = {
              rep_unit: timed ? (value as 'minutes' | 'seconds') : ('reps' as const),
              rep_mode: value === 'amrap' ? ('amrap' as const) : undefined,
              duration_minutes: undefined,
              reps: value === 'amrap' ? null : amount,
              reps_max: null,
            }
            setRepsMode('fixed')
            onPatch(item.draftKey, {
              ...patch,
              ...(timed && (!ex.load_source || ex.load_source === 'unresolvable')
                ? {
                    load_source:
                      ex.kg != null ? 'absolute' : ex.rpe_target != null ? 'rpe' : 'duration',
                  }
                : {}),
              ...(!timed && ex.load_source === 'duration'
                ? { load_source: 'rpe', rpe_target: 8 }
                : {}),
              ...(plan.length
                ? {
                    set_plan: plan.map((set) => ({
                      ...set,
                      reps:
                        value === 'amrap'
                          ? null
                          : timed &&
                              (oldUnit === 'minutes' || oldUnit === 'seconds') &&
                              oldUnit !== value &&
                              set.reps != null
                            ? value === 'seconds'
                              ? set.reps * 60
                              : set.reps / 60
                            : set.reps ?? amount,
                      reps_max: null,
                    })),
                  }
                : {}),
            })
          }}
          data={[
            { label: 'Reps', value: 'reps' },
            { label: 'AMRAP', value: 'amrap' },
            { label: 'Minutes', value: 'minutes' },
            { label: 'Seconds', value: 'seconds' },
          ]}
          disabled={readOnly}
        />
        {(ex.rep_unit === 'minutes' || ex.rep_unit === 'seconds' || ex.duration_minutes != null) && (
          <Select
            aria-label={`${ex.name} load type`}
            size="xs"
            w={130}
            value={
              ex.load_source === 'rpe'
                ? 'rpe'
                : ex.load_source === 'percentage'
                  ? 'percentage'
                  : ex.load_source === 'absolute' || ex.kg != null
                    ? 'absolute'
                    : ex.load_source === 'distance'
                      ? 'distance'
                    : 'duration'
            }
            data={[
              { value: 'duration', label: 'Duration' },
              { value: 'distance', label: 'Distance' },
              { value: 'rpe', label: 'RPE' },
              { value: 'absolute', label: 'Weight' },
              ...(ex.load_source === 'percentage'
                ? [{ value: 'percentage', label: 'Percentage' }]
                : []),
            ]}
            onChange={(value) => {
              if (value === 'duration')
                onPatch(item.draftKey, { load_source: 'duration', kg: null, rpe_target: null })
              if (value === 'distance')
                onPatch(item.draftKey, { load_source: 'distance', kg: null, rpe_target: null })
              if (value === 'rpe')
                onPatch(item.draftKey, { load_source: 'rpe', rpe_target: ex.rpe_target ?? 8 })
              if (value === 'absolute')
                onPatch(item.draftKey, { load_source: 'absolute', kg: ex.kg ?? 0 })
            }}
            allowDeselect={false}
            disabled={readOnly}
          />
        )}
        {(!ex.rep_unit || ex.rep_unit === 'reps') && !ex.duration_minutes && ex.rep_mode !== 'amrap' && (
          <SegmentedControl
            size="xs"
            value={repsMode}
            onChange={(next) => changeRepsMode(next as RepsMode)}
            data={[
              { label: 'Fixed reps', value: 'fixed' },
              { label: 'Rep range', value: 'range' },
            ]}
            disabled={readOnly}
          />
        )}
      </Group>

      {layout === 'straight' ? (
        <Group gap={6} wrap="wrap" align="center">
          {setsInput}
          <span className="if-designer-at">x</span>
          {ex.rep_mode === 'amrap' ? (
            <span>AMRAP</span>
          ) : (
            renderReps(
              ex.reps ?? ex.duration_minutes,
              ex.reps_max,
              (patch) =>
                onPatch(item.draftKey, {
                  ...patch,
                  ...(ex.duration_minutes != null
                    ? { rep_unit: 'minutes', duration_minutes: undefined }
                    : {}),
                }),
              ex.name,
            )
          )}
          {(ex.rep_unit === 'minutes' || ex.duration_minutes != null) && <span>min</span>}
          {ex.rep_unit === 'seconds' && <span>sec</span>}
          {(ex.load_source === 'distance' || ex.load_source === 'duration') && (
            <Group gap={4} wrap="nowrap">
              <TextInput
                type="number"
                aria-label={`${ex.name} distance`}
                value={ex.distance_km == null ? '' : unit === 'lb' ? (ex.distance_km * 0.621371).toFixed(2) : ex.distance_km}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  onPatch(item.draftKey, { distance_km: value === '' ? null : Number(value) / (unit === 'lb' ? 0.621371 : 1) })
                }}
                step={0.01}
                disabled={readOnly}
                w={88}
              />
              <span>{unit === 'lb' ? 'mi' : 'km'}</span>
            </Group>
          )}
          <span className="if-designer-at">@</span>
          {renderLoad(
            ex.kg,
            ex.rpe_target,
            (patch) => onPatch(item.draftKey, patch),
            ex.name,
          )}
        </Group>
      ) : (
        <Stack gap={6}>
          <Group gap={6} align="center">
            <span className="if-designer-at">Sets</span>
            {setsInput}
          </Group>
          {plan.map((set, setIndex) => (
            <Group key={setIndex} gap={6} wrap="nowrap" align="center">
              <span className="if-designer-at" style={{ width: 40 }}>
                Set {setIndex + 1}
              </span>
              {ex.rep_mode === 'amrap' ? (
                <span>AMRAP</span>
              ) : (
                renderReps(
                  set.reps,
                  set.reps_max,
                  (patch) => updateSet(setIndex, patch),
                  `Set ${setIndex + 1}`,
                )
              )}
              {ex.rep_unit === 'minutes' && <span>min</span>}
              {ex.rep_unit === 'seconds' && <span>sec</span>}
              <span className="if-designer-at">@</span>
              {renderLoad(
                set.kg,
                set.rpe_target,
                (patch) => updateSet(setIndex, patch),
                `Set ${setIndex + 1}`,
              )}
            </Group>
          ))}
        </Stack>
      )}

      {showNotes && (
        <TextInput
          label="Notes"
          size="xs"
          value={ex.notes ?? ''}
          onChange={(e) => onPatch(item.draftKey, { notes: e.currentTarget.value })}
          disabled={readOnly}
          data-testid={`${testIdPrefix}-notes`}
        />
      )}

      {showCoachNotes && (
        <Textarea
          label="Coach Notes"
          size="xs"
          value={ex.coach_notes ?? ''}
          onChange={(e) => onPatch(item.draftKey, { coach_notes: e.currentTarget.value })}
          autosize
          minRows={1}
          maxRows={3}
          disabled={readOnly}
          data-testid={`${testIdPrefix}-coach-notes`}
        />
      )}

      {!readOnly && (!showCoachNotes || substitutions.length === 0) && (
        <Group gap="xs" wrap="wrap">
          {!showCoachNotes && (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<Plus size={12} />}
              onClick={() => setCoachNotesOpen(true)}
              data-testid={`${testIdPrefix}-add-coach-notes`}
            >
              Coach note
            </Button>
          )}
          {substitutions.length === 0 && (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<Plus size={12} />}
              onClick={() => onAddAlternative(item.draftKey)}
              data-testid={`${testIdPrefix}-add-sub`}
            >
              Substitution
            </Button>
          )}
        </Group>
      )}

      {substitutions.length > 0 && (
        <Box
          pt="xs"
          mt={2}
          style={{ borderTop: '1px dashed var(--color-border-tertiary)' }}
        >
          <Group justify="space-between" align="center" mb="xs">
            <Group gap="xs">
              <ArrowLeftRight size={13} />
              <Text size="xs" fw={500} c="dimmed">
                Substitutions
              </Text>
              <Badge size="xs" variant="light" color="blue">
                {substitutions.length}
              </Badge>
            </Group>
            {!readOnly && (
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<Plus size={12} />}
                onClick={() => onAddAlternative(item.draftKey)}
                data-testid={`${testIdPrefix}-add-sub`}
              >
                Add Substitution
              </Button>
            )}
          </Group>

          <Stack gap="xs">
            {substitutions.map((sub, subIdx) => (
              <Box
                key={sub.draftKey}
                p="xs"
                style={{
                  background: 'var(--color-background-primary)',
                  border: '0.5px solid var(--color-border-tertiary)',
                  borderRadius: 6,
                }}
                data-testid={`${testIdPrefix}-sub-${subIdx}`}
              >
                <PlannedExerciseAlternativeFields
                  alternative={sub.alternative}
                  glossary={glossary}
                  glossaryNames={glossaryNames}
                  onChange={(patch) => onPatchAlternative(item.draftKey, sub.draftKey, patch)}
                  onRemove={() => onRemoveAlternative(item.draftKey, sub.draftKey)}
                  disabled={readOnly}
                  nameLabel={`Substitution ${subIdx + 1}`}
                  testIdPrefix={`${testIdPrefix}-sub-${subIdx}`}
                />
              </Box>
            ))}
          </Stack>
        </Box>
      )}
    </div>
  )
}
