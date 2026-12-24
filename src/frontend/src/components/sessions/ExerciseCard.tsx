import { useState } from 'react'
import {
  ActionIcon,
  Autocomplete,
  Box,
  Button,
  Collapse,
  Group,
  Menu,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  Calculator,
  ChevronDown,
  ClipboardList,
  Film,
  GripVertical,
  History,
  MoreHorizontal,
  Plus,
  Trash2,
  Trophy,
} from 'lucide-react'
import type { Exercise, ExerciseSetData, PlannedExerciseAlternative, SessionVideo, SetStatus } from '@powerlifting/types'
import { distanceUnit, fromDisplayDistance, fromDisplayUnit, toDisplayDistance, toDisplayUnit } from '@/utils/units'
import { formatPlannedExercise } from '@/utils/plannedPrescription'
import {
  exerciseDragId,
  failedReasonLabels,
  isNonNegative,
  isNonNegativeInteger,
  isPositiveInteger,
  isValidRpe,
  normalizeFailedSetReasons,
  normalizeSetData,
  normalizeSetStatuses,
} from '@/utils/sessionSets'
import DraftNumberInput from './DraftNumberInput'
import ExerciseSetGrid from './ExerciseSetGrid'
import SetStatusCheck from './SetStatusCheck'

type ExerciseLayout = 'straight' | 'per-set'

interface ExerciseCardProps {
  exercise: Exercise
  index: number
  plannedSets: ExerciseSetData[]
  coachNotes?: string | null
  alternatives?: PlannedExerciseAlternative[]
  swappingPlan?: boolean
  onSwapExercise?: (alternativeIndex: number) => void
  lastLabel: string | null
  setVideos: SessionVideo[][]
  glossaryNames: string[]
  unit: 'kg' | 'lb'
  active: boolean
  disabled: boolean
  onRemove: (index: number) => void
  onUpdate: (index: number, field: keyof Exercise, value: unknown) => void
  onUpdateSets: (index: number, count: number) => void
  onUpdateStraight: (index: number, field: keyof ExerciseSetData, value: number | null) => void
  onUpdateSet: (exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => void
  onSelectStatus: (exerciseIndex: number, setIndex: number, status: SetStatus) => void
  onEditReasons: (exerciseIndex: number, setIndex: number) => void
  onOpenHistory: () => void
  onOpenPrs: () => void
  onOpenAssistant: () => void
  onOpenToolkit: () => void
  onShowVideos: () => void
}

function targetLabel(set: ExerciseSetData | undefined, unit: 'kg' | 'lb'): string {
  if (!set) return '—'
  const parts: string[] = []
  if (set.kg !== null && set.kg !== undefined) parts.push(`${toDisplayUnit(set.kg, unit)}×${set.reps ?? '?'}`)
  else if (set.reps !== null && set.reps !== undefined) parts.push(`${set.reps}`)
  if (set.rpe !== null && set.rpe !== undefined) parts.push(`@${set.rpe}`)
  return parts.length ? parts.join(' ') : '—'
}

export default function ExerciseCard({
  exercise,
  index,
  plannedSets,
  coachNotes,
  alternatives,
  swappingPlan,
  onSwapExercise,
  lastLabel,
  setVideos,
  glossaryNames,
  unit,
  active,
  disabled,
  onRemove,
  onUpdate,
  onUpdateSets,
  onUpdateStraight,
  onUpdateSet,
  onSelectStatus,
  onEditReasons,
  onOpenHistory,
  onOpenPrs,
  onOpenAssistant,
  onOpenToolkit,
  onShowVideos,
}: ExerciseCardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: exerciseDragId(exercise, index),
    disabled,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 1000 : undefined,
    opacity: isDragging ? 0.5 : 1,
  }

  const setData = normalizeSetData(exercise)
  const setStatuses = normalizeSetStatuses(exercise)
  const failedReasons = normalizeFailedSetReasons(exercise, setStatuses)
  const [layout, setLayout] = useState<ExerciseLayout>('per-set')
  const [collapsed, setCollapsed] = useState(false)
  const [notesOpen, setNotesOpen] = useState(Boolean(exercise.notes))
  const straight: ExerciseSetData = setData[0] ?? { reps: exercise.reps ?? null, kg: exercise.kg ?? null, rpe: exercise.rpe ?? null }
  const linkedVideoCount = setVideos.reduce((total, videos) => total + videos.length, 0)
  const hasFailedSet = setStatuses.includes('failed')
  const targetLabels = setData.map((_, setIndex) => targetLabel(plannedSets[setIndex], unit))
  const hasNotes = notesOpen || Boolean(exercise.notes)
  const formatLoad = (kg: number) => `${toDisplayUnit(kg, unit)}${unit}`
  const hasCoachNotes = Boolean(coachNotes?.trim())
  const hasAlternatives = Boolean(alternatives && alternatives.length > 0 && onSwapExercise)
  const distanceMode = exercise.kg == null && (exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds' || exercise.distance_km != null || exercise.load_source === 'duration' || exercise.load_source === 'distance')

  const setRepMode = (value: string) => {
    if ((value === 'minutes' || value === 'seconds') && (exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds') && exercise.rep_unit !== value) {
      setData.forEach((set, setIndex) => {
        if (set.reps != null) onUpdateSet(index, setIndex, { reps: value === 'seconds' ? set.reps * 60 : set.reps / 60 })
      })
    }
    onUpdate(index, 'rep_unit', value === 'minutes' || value === 'seconds' ? value : 'reps')
    onUpdate(index, 'rep_mode', value === 'amrap' ? 'amrap' : undefined)
  }

  const currentRepMode = exercise.rep_mode === 'amrap' ? 'amrap' : exercise.rep_unit ?? 'reps'

  return (
    <Paper
      ref={setNodeRef}
      style={style}
      withBorder
      p={0}
      radius={10}
      className="if-exercise-card"
      data-active={active || undefined}
      data-testid={`session-exercise-${index}`}
    >
      <div className="if-exercise-header">
        <Box
          ref={setActivatorNodeRef}
          {...(disabled ? {} : attributes)}
          {...(disabled ? {} : listeners)}
          className="if-exercise-drag"
          style={{ cursor: disabled ? 'default' : 'grab', touchAction: 'none' }}
          data-testid={`exercise-drag-handle-${index}`}
        >
          <GripVertical size={16} />
        </Box>
        <span
          className="if-mock-pill"
          style={{ background: 'var(--color-background-secondary)', borderColor: 'transparent', color: 'var(--color-text-secondary)', fontSize: 11, flexShrink: 0 }}
          data-testid={`exercise-index-${index}`}
        >
          #{index + 1}
        </span>
        <Autocomplete
          value={exercise.name}
          onChange={(newName) => onUpdate(index, 'name', newName)}
          data={glossaryNames}
          placeholder="Exercise name"
          size="sm"
          style={{ flex: 1, minWidth: 0 }}
          styles={{
            input: {
              background: 'transparent',
              borderColor: 'transparent',
              color: 'var(--text-primary)',
              fontWeight: 500,
            },
          }}
          disabled={disabled}
          data-testid={`exercise-name-${index}`}
        />
        {hasFailedSet && (
          <Tooltip label="Contains failed sets">
            <AlertTriangle size={14} color="var(--mantine-color-red-6)" />
          </Tooltip>
        )}
        <ActionIcon
          size={44}
          variant="subtle"
          color="gray"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={collapsed ? 'Expand exercise' : 'Collapse exercise'}
          aria-expanded={!collapsed}
          data-testid={`exercise-collapse-${index}`}
        >
          <ChevronDown size={18} className="if-exercise-collapse" data-collapsed={collapsed} />
        </ActionIcon>
      </div>

      <Collapse expanded={!collapsed}>
        <Box p="12px 14px">
          {(hasCoachNotes || hasAlternatives) && (
            <Stack gap={6} mb="xs">
              {hasCoachNotes && (
                <Box
                  p="6px 10px"
                  style={{
                    background: 'var(--status-info-bg)',
                    border: '1px solid var(--status-info-border)',
                    borderRadius: 6,
                  }}
                  data-testid={`exercise-coach-notes-${index}`}
                >
                  <Group gap={6} wrap="nowrap" align="flex-start">
                    <ClipboardList size={13} color="var(--status-info-text)" style={{ marginTop: 2, flexShrink: 0 }} />
                    <Text size="xs" style={{ color: 'var(--color-text-primary)', overflowWrap: 'anywhere' }}>
                      <Text span fw={600} style={{ color: 'var(--status-info-text)' }}>Coach cue: </Text>
                      {coachNotes!.trim()}
                    </Text>
                  </Group>
                </Box>
              )}

              {hasAlternatives && (
                <Group gap={6} wrap="wrap" align="center" data-testid={`exercise-alternatives-${index}`}>
                  <Text size="xs" c="dimmed">Swap:</Text>
                  {alternatives!.map((alt, altIdx) => (
                    <Tooltip
                      key={`${alt.id || alt.name}-${altIdx}`}
                      label={alt.coach_notes?.trim() || `Switch to ${alt.name}`}
                      multiline
                      maw={260}
                    >
                      <Button
                        size="compact-xs"
                        variant="light"
                        leftSection={<ArrowLeftRight size={11} />}
                        onClick={() => onSwapExercise?.(altIdx)}
                        disabled={disabled || swappingPlan}
                        loading={swappingPlan}
                        data-testid={`exercise-swap-${index}-${altIdx}`}
                      >
                        {alt.name} ({formatPlannedExercise(alt, formatLoad)})
                      </Button>
                    </Tooltip>
                  ))}
                </Group>
              )}
            </Stack>
          )}
          {layout === 'straight' ? (
            <Stack gap="xs">
              <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
                <Box>
                  <Text className="if-small-label">Sets</Text>
                  <DraftNumberInput
                    value={exercise.sets}
                    onValueChange={(next) => next !== null && onUpdateSets(index, next)}
                    isValid={isPositiveInteger}
                    nullable={false}
                    commitOnlyValid
                    size="sm"
                    classNames={{ input: 'if-control-input' }}
                    disabled={disabled}
                    data-testid={`exercise-sets-${index}`}
                  />
                </Box>
                <Box>
                  <Text className="if-small-label">
                    {exercise.rep_mode === 'amrap' ? 'AMRAP reps' : exercise.rep_unit === 'minutes' ? 'Minutes' : exercise.rep_unit === 'seconds' ? 'Seconds' : 'Reps'}
                  </Text>
                  <DraftNumberInput
                    value={straight.reps}
                    onValueChange={(next) => onUpdateStraight(index, 'reps', next)}
                    isValid={exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds' ? isNonNegative : isNonNegativeInteger}
                    size="sm"
                    classNames={{ input: 'if-control-input' }}
                    disabled={disabled}
                    data-testid={`exercise-reps-${index}`}
                  />
                </Box>
                <Box>
                  <Text className="if-small-label">{distanceMode ? distanceUnit(unit) : unit}</Text>
                  <DraftNumberInput
                    value={distanceMode ? straight.distance_km : straight.kg}
                    onValueChange={(next) => {
                      if (distanceMode) {
                        onUpdateStraight(index, 'distance_km', next)
                        onUpdateStraight(index, 'kg', null)
                      } else onUpdateStraight(index, 'kg', next)
                    }}
                    isValid={isNonNegative}
                    toDisplay={distanceMode ? (km) => toDisplayDistance(km, unit) : (kg) => toDisplayUnit(kg, unit)}
                    fromDisplay={distanceMode ? (value) => fromDisplayDistance(value, unit) : (value) => fromDisplayUnit(value, unit)}
                    size="sm"
                    classNames={{ input: 'if-control-input' }}
                    disabled={disabled}
                    data-testid={`exercise-${distanceMode ? 'distance' : 'weight'}-${index}`}
                  />
                </Box>
                <Box>
                  <Text className="if-small-label">RPE</Text>
                  <DraftNumberInput
                    value={straight.rpe}
                    onValueChange={(next) => onUpdateStraight(index, 'rpe', next)}
                    isValid={isValidRpe}
                    placeholder="1-10"
                    size="sm"
                    classNames={{ input: 'if-control-input' }}
                    disabled={disabled}
                    data-testid={`exercise-rpe-${index}`}
                  />
                </Box>
              </SimpleGrid>
              {setStatuses.length > 0 && (
                <Box>
                  <Text className="if-small-label">Set status</Text>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                    {setStatuses.map((status, setIndex) => (
                      <SetStatusCheck
                        key={setIndex}
                        status={status}
                        setNumber={setIndex + 1}
                        disabled={disabled}
                        reasonLabel={failedReasonLabels(failedReasons[setIndex] || [])}
                        onSelect={(next) => onSelectStatus(index, setIndex, next)}
                        onEditReasons={() => onEditReasons(index, setIndex)}
                        testId={`set-status-${index}-${setIndex}`}
                      />
                    ))}
                  </div>
                </Box>
              )}
            </Stack>
          ) : (
            <ExerciseSetGrid
              sets={setData}
              statuses={setStatuses}
              reasonLabels={failedReasons.map((reasons) => failedReasonLabels(reasons))}
              unit={unit}
              repUnit={exercise.rep_unit}
              repMode={exercise.rep_mode}
              distanceMode={distanceMode}
              disabled={disabled}
              targetLabels={targetLabels}
              lastLabel={lastLabel}
              onUpdateSet={(setIndex, patch) => onUpdateSet(index, setIndex, patch)}
              onSelectStatus={(setIndex, status) => onSelectStatus(index, setIndex, status)}
              onEditReasons={(setIndex) => onEditReasons(index, setIndex)}
              testIdPrefix={`exercise-${index}`}
            />
          )}

          {hasNotes && (
            <Box mt="xs">
              <Text className="if-small-label">Notes</Text>
              <Textarea
                value={exercise.notes || ''}
                onChange={(event) => onUpdate(index, 'notes', event.currentTarget.value)}
                placeholder="Exercise notes..."
                size="sm"
                autosize
                minRows={1}
                maxRows={4}
                className="if-exercise-notes"
                disabled={disabled}
                data-testid={`exercise-notes-${index}`}
              />
            </Box>
          )}
        </Box>
      </Collapse>

      <div className="if-exercise-footer">
        <Button
          size="compact-xs"
          variant="subtle"
          leftSection={<Plus size={12} />}
          onClick={() => onUpdateSets(index, Math.max(1, Math.round(Number(exercise.sets) || 0) + 1))}
          disabled={disabled}
          data-testid={`exercise-add-set-${index}`}
        >
          Add Set
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          leftSection={<History size={12} />}
          onClick={onOpenHistory}
          disabled={!exercise.name.trim()}
          data-testid={`exercise-history-${index}`}
        >
          History
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          leftSection={<Trophy size={12} />}
          onClick={onOpenPrs}
          disabled={!exercise.name.trim()}
          data-testid={`exercise-prs-${index}`}
        >
          PRs
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          leftSection={<Film size={12} />}
          onClick={onShowVideos}
          data-testid={`exercise-videos-${index}`}
        >
          Videos{linkedVideoCount > 0 ? ` (${linkedVideoCount})` : ''}
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          onClick={() => setNotesOpen((value) => !value)}
          disabled={disabled && !hasNotes}
          data-testid={`exercise-note-toggle-${index}`}
        >
          {hasNotes ? 'Notes' : '+ Note'}
        </Button>
        <Menu withinPortal position="bottom-end" shadow="md" width={240}>
          <Menu.Target>
            <ActionIcon
              size={44}
              variant="subtle"
              color="gray"
              title="Exercise actions"
              aria-label={`Exercise actions for ${exercise.name || 'unnamed'}`}
              data-testid={`exercise-menu-${index}`}
              ml="auto"
            >
              <MoreHorizontal size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item onClick={() => { onUpdate(index, 'kg', null); onUpdate(index, 'load_source', 'distance') }} disabled={disabled || distanceMode} styles={{ item: { minHeight: 44, paddingInline: 12 } }}>Distance</Menu.Item>
            <Menu.Item onClick={() => { onUpdate(index, 'distance_km', null); onUpdate(index, 'load_source', 'weight') }} disabled={disabled || !distanceMode} styles={{ item: { minHeight: 44, paddingInline: 12 } }}>Weight</Menu.Item>
            <Menu.Item
              leftSection={<Bot size={16} />}
              onClick={onOpenAssistant}
              disabled={disabled}
              styles={{ item: { minHeight: 44, paddingInline: 12 } }}
            >
              Assistant
            </Menu.Item>
            <Menu.Item
              leftSection={<Calculator size={16} />}
              onClick={onOpenToolkit}
              disabled={disabled}
              styles={{ item: { minHeight: 44, paddingInline: 12 } }}
            >
              Plate Calculator
            </Menu.Item>
            <Menu.Sub>
              <Menu.Sub.Target>
                <Menu.Sub.Item styles={{ item: { minHeight: 44, paddingInline: 12 } }}>Rep Mode</Menu.Sub.Item>
              </Menu.Sub.Target>
              <Menu.Sub.Dropdown>
                {[
                  { value: 'reps', label: 'Reps' },
                  { value: 'amrap', label: 'AMRAP' },
                  { value: 'minutes', label: 'Minutes' },
                  { value: 'seconds', label: 'Seconds' },
                ].map((option) => (
                  <Menu.Item
                    key={option.value}
                    onClick={() => setRepMode(option.value)}
                    disabled={disabled}
                    rightSection={currentRepMode === option.value ? '•' : undefined}
                    styles={{ item: { minHeight: 44, paddingInline: 12 } }}
                  >
                    {option.label}
                  </Menu.Item>
                ))}
              </Menu.Sub.Dropdown>
            </Menu.Sub>
            <Menu.Item
              onClick={() => setLayout(layout === 'straight' ? 'per-set' : 'straight')}
              styles={{ item: { minHeight: 44, paddingInline: 12 } }}
            >
              {layout === 'straight' ? 'Per Set' : 'Straight Sets'}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
              color="red"
              leftSection={<Trash2 size={16} />}
              onClick={() => onRemove(index)}
              disabled={disabled}
              styles={{ item: { minHeight: 44, paddingInline: 12 } }}
              data-testid={`exercise-delete-${index}`}
            >
              Delete Exercise
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </Paper>
  )
}

