import { ArrowLeftRight, ClipboardList, Plus } from 'lucide-react'
import { Badge, Box, Button, Group, Paper, Stack, Text, Tooltip } from '@mantine/core'
import type { PlannedExercise, SessionAlternative } from '@powerlifting/types'
import { formatPlannedExercise } from '@/utils/plannedPrescription'
import { toDisplayUnit } from '@/utils/units'

interface SessionPlanBarProps {
  coachNotes?: string | null
  alternatives?: SessionAlternative[]
  activeDayLabel?: string
  readOnly: boolean
  swapping: boolean
  onSwapDay: (alternativeIndex: number) => void
}

export function SessionPlanBar({
  coachNotes,
  alternatives = [],
  activeDayLabel,
  readOnly,
  swapping,
  onSwapDay,
}: SessionPlanBarProps) {
  const hasCoachNotes = Boolean(coachNotes?.trim())
  const hasAlternatives = alternatives.length > 0

  if (!hasCoachNotes && !hasAlternatives) return null

  return (
    <Stack gap={8} data-testid="session-plan-bar">
      {hasCoachNotes && (
        <Box
          p="10px 12px"
          style={{
            background: 'var(--status-info-bg)',
            border: '1px solid var(--status-info-border)',
            borderRadius: 8,
          }}
          data-testid="session-coach-notes"
        >
          <Group gap={8} wrap="nowrap" align="flex-start">
            <ClipboardList size={15} color="var(--status-info-text)" style={{ marginTop: 2, flexShrink: 0 }} />
            <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
              <Text
                size="xs"
                fw={600}
                style={{
                  color: 'var(--status-info-text)',
                  fontSize: 10,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                Coach Focus
              </Text>
              <Text size="sm" style={{ color: 'var(--color-text-primary)', overflowWrap: 'anywhere' }}>
                {coachNotes!.trim()}
              </Text>
            </Stack>
          </Group>
        </Box>
      )}

      {hasAlternatives && (
        <Paper
          withBorder
          p="10px 12px"
          radius={8}
          className="if-card"
          data-testid="session-day-alternatives"
        >
          <Stack gap={8}>
            <Group justify="space-between" wrap="wrap" gap={6}>
              <Group gap={6} wrap="nowrap">
                <ArrowLeftRight size={14} color="var(--color-text-secondary)" />
                <Text
                  size="xs"
                  fw={500}
                  style={{
                    color: 'var(--color-text-secondary)',
                    fontSize: 10,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                  }}
                >
                  Same-Day Alternatives
                </Text>
              </Group>
              <Badge size="xs" variant="light" color="blue" data-testid="session-active-day-label">
                Active: {activeDayLabel || 'Primary workout'}
              </Badge>
            </Group>

            <Group gap={6} wrap="wrap">
              {alternatives.map((alt, idx) => {
                const count = alt.planned_exercises?.length ?? 0
                const tooltip = alt.coach_notes?.trim()
                  ? `${alt.coach_notes.trim()} (${count} exercise${count !== 1 ? 's' : ''})`
                  : `Switch workout plan to ${alt.label} (${count} exercise${count !== 1 ? 's' : ''})`
                return (
                  <Tooltip key={alt.id || idx} label={tooltip} multiline maw={280}>
                    <Button
                      size="compact-xs"
                      variant="default"
                      leftSection={<ArrowLeftRight size={12} />}
                      onClick={() => onSwapDay(idx)}
                      disabled={readOnly || swapping}
                      loading={swapping}
                      data-testid={`session-day-swap-${alt.id || idx}`}
                    >
                      {alt.label || `Alternative ${idx + 1}`}
                      {count > 0 ? ` (${count})` : ''}
                    </Button>
                  </Tooltip>
                )
              })}
            </Group>
          </Stack>
        </Paper>
      )}
    </Stack>
  )
}

interface UnmatchedPlannedListProps {
  items: Array<{ planned: PlannedExercise; plannedIndex: number }>
  unit: 'kg' | 'lb'
  readOnly: boolean
  swapping: boolean
  onSwapExercise: (plannedIndex: number, alternativeIndex: number) => void
  onAddToLog: (planned: PlannedExercise) => void
}

export function UnmatchedPlannedList({
  items,
  unit,
  readOnly,
  swapping,
  onSwapExercise,
  onAddToLog,
}: UnmatchedPlannedListProps) {
  if (items.length === 0) return null
  const formatLoad = (kg: number) => `${toDisplayUnit(kg, unit)}${unit}`

  return (
    <Box
      p="10px 12px"
      mb="sm"
      style={{
        background: 'var(--color-background-secondary)',
        border: '1px solid var(--color-border-tertiary)',
        borderRadius: 8,
      }}
      data-testid="session-active-plan"
    >
      <Stack gap={8}>
        <Text
          size="xs"
          fw={600}
          style={{
            color: 'var(--color-text-secondary)',
            fontSize: 10,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}
        >
          Active Plan
        </Text>

        {items.map(({ planned, plannedIndex }) => {
          const alternatives = planned.alternatives ?? []
          return (
            <Stack
              key={`${planned.id || planned.name}-${plannedIndex}`}
              gap={4}
              p="8px 10px"
              style={{
                background: 'var(--color-background-primary)',
                border: '1px solid var(--color-border-tertiary)',
                borderRadius: 6,
              }}
              data-testid={`planned-exercise-${plannedIndex}`}
            >
              <Group justify="space-between" wrap="wrap" gap={6}>
                <Group gap={8} wrap="wrap" style={{ flex: 1, minWidth: 0 }}>
                  <Text size="sm" fw={500}>{planned.name}</Text>
                  <Text size="xs" c="dimmed" className="if-num">
                    {formatPlannedExercise(planned, formatLoad)}
                  </Text>
                </Group>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  leftSection={<Plus size={12} />}
                  onClick={() => onAddToLog(planned)}
                  disabled={readOnly}
                  data-testid={`planned-exercise-log-${plannedIndex}`}
                >
                  Log
                </Button>
              </Group>

              {planned.coach_notes?.trim() && (
                <Text
                  size="xs"
                  style={{ color: 'var(--status-info-text)', overflowWrap: 'anywhere' }}
                  data-testid={`planned-exercise-coach-notes-${plannedIndex}`}
                >
                  Coach cue: {planned.coach_notes.trim()}
                </Text>
              )}

              {alternatives.length > 0 && (
                <Group gap={6} wrap="wrap" align="center" mt={2}>
                  <Text size="xs" c="dimmed">Swap:</Text>
                  {alternatives.map((alt, altIdx) => (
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
                        onClick={() => onSwapExercise(plannedIndex, altIdx)}
                        disabled={readOnly || swapping}
                        loading={swapping}
                        data-testid={`planned-exercise-swap-${plannedIndex}-${altIdx}`}
                      >
                        {alt.name} ({formatPlannedExercise(alt, formatLoad)})
                      </Button>
                    </Tooltip>
                  ))}
                </Group>
              )}
            </Stack>
          )
        })}
      </Stack>
    </Box>
  )
}
