import React, { useState } from 'react'
import { SimpleGrid, Paper, Text, Stack, Group, Badge, Box, Button } from '@mantine/core'
import { ArrowLeftRight, ClipboardList } from 'lucide-react'
import type { Template, TemplateExercise, TemplateExerciseAlternative, TemplateSession } from '@powerlifting/types'
import { LoadTypeBadge } from '../shared/LoadTypeBadge'
import { templatePrescription } from '../../utils/templatePrescription'

interface Props {
  template: Template
}

function formatTemplateLoad(ex: TemplateExerciseAlternative): string {
  const parts = [templatePrescription(ex)]
  if (ex.load_type === 'rpe' && ex.rpe_target != null) parts.push(`@ RPE ${ex.rpe_target}`)
  if (ex.load_type === 'percentage' && ex.load_value != null) {
    const pct = ex.load_value > 1 ? ex.load_value : ex.load_value * 100
    parts.push(`(${pct.toFixed(0)}%)`)
  }
  if (ex.load_type === 'absolute' && ex.load_value != null) parts.push(`${ex.load_value}kg`)
  if (ex.load_type !== 'rpe' && ex.rpe_target != null) parts.push(`@ RPE ≤${ex.rpe_target}`)
  return parts.join(' ')
}

function ExercisePreviewRow({ exercise }: { exercise: TemplateExercise }) {
  const substitutions = exercise.alternatives ?? []
  const trimmedCoachNotes = exercise.coach_notes?.trim() || ''
  const trimmedNotes = exercise.notes?.trim() || ''
  const hasFeatures = Boolean(trimmedCoachNotes) || substitutions.length > 0

  if (!hasFeatures) {
    return (
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" truncate>{exercise.name}</Text>
          <Text size="xs" c="dimmed">
            {formatTemplateLoad(exercise)}
          </Text>
        </Stack>
        {exercise.load_type && <LoadTypeBadge source={exercise.load_type} />}
      </Group>
    )
  }

  return (
    <Stack gap={4}>
      <Group justify="space-between" wrap="nowrap" gap="xs" align="flex-start">
        <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>{exercise.name}</Text>
          <Text size="xs" c="dimmed" className="if-num">
            {formatTemplateLoad(exercise)}
          </Text>
          {trimmedCoachNotes && (
            <Text size="xs" style={{ color: 'var(--status-info-text)', overflowWrap: 'anywhere' }}>
              Coach: {trimmedCoachNotes}
            </Text>
          )}
          {trimmedNotes && (
            <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
              Note: {trimmedNotes}
            </Text>
          )}
        </Stack>
        {exercise.load_type && <LoadTypeBadge source={exercise.load_type} />}
      </Group>

      {substitutions.length > 0 && (
        <Stack
          gap={4}
          pl="xs"
          ml={4}
          style={{ borderLeft: '2px solid var(--status-info-border)' }}
        >
          <Group gap={4} wrap="nowrap">
            <ArrowLeftRight size={11} color="var(--status-info-text)" />
            <Text size="xs" fw={500} c="dimmed">
              Substitutions ({substitutions.length})
            </Text>
          </Group>
          {substitutions.map((sub, subIdx) => (
            <Group key={subIdx} justify="space-between" wrap="nowrap" gap="xs" align="flex-start">
              <Stack gap={1} style={{ flex: 1, minWidth: 0 }}>
                <Text size="xs" fw={500} style={{ overflowWrap: 'anywhere' }}>{sub.name}</Text>
                <Text size="xs" c="dimmed" className="if-num">
                  {formatTemplateLoad(sub)}
                </Text>
                {sub.coach_notes?.trim() && (
                  <Text size="xs" style={{ color: 'var(--status-info-text)', overflowWrap: 'anywhere' }}>
                    Coach: {sub.coach_notes.trim()}
                  </Text>
                )}
                {sub.notes?.trim() && (
                  <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                    Note: {sub.notes.trim()}
                  </Text>
                )}
              </Stack>
              {sub.load_type && <LoadTypeBadge source={sub.load_type} />}
            </Group>
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function SessionCard({ session }: { session: TemplateSession }) {
  const dayAlternatives = session.alternatives ?? []
  const hasDayAlternatives = dayAlternatives.length > 0
  const [selectedOption, setSelectedOption] = useState<string>('primary')
  const activeAlternative = selectedOption === 'primary'
    ? null
    : dayAlternatives.find((alt) => alt.id === selectedOption) ?? null
  const activeExercises = activeAlternative ? activeAlternative.exercises : session.exercises
  const activeCoachNotes = activeAlternative ? activeAlternative.coach_notes : session.coach_notes
  const trimmedCoachNotes = activeCoachNotes?.trim() || ''

  return (
    <Paper withBorder p="md" radius="md" data-testid={`template-detail-session-${session.id}`}>
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={500}>Day {session.day_of_week || '?'}</Text>
          {hasDayAlternatives ? (
            <Group gap={4} wrap="wrap">
              {session.label && <Badge variant="light">{session.label}</Badge>}
              <Badge size="xs" variant="light" color="violet">
                +{dayAlternatives.length} alt day{dayAlternatives.length !== 1 ? 's' : ''}
              </Badge>
            </Group>
          ) : (
            session.label && <Badge variant="light">{session.label}</Badge>
          )}
        </Group>

        {hasDayAlternatives && (
          <Group gap={4} wrap="wrap" data-testid={`template-detail-day-options-${session.id}`}>
            <Button
              size="compact-xs"
              variant={selectedOption === 'primary' ? 'filled' : 'default'}
              onClick={() => setSelectedOption('primary')}
              data-testid={`template-day-option-${session.id}-primary`}
            >
              Primary
            </Button>
            {dayAlternatives.map((alt) => (
              <Button
                key={alt.id}
                size="compact-xs"
                variant={selectedOption === alt.id ? 'filled' : 'default'}
                onClick={() => setSelectedOption(alt.id)}
                data-testid={`template-day-option-${session.id}-${alt.id}`}
              >
                {alt.label}
              </Button>
            ))}
          </Group>
        )}

        {trimmedCoachNotes && (
          <Box
            p="6px 8px"
            style={{
              background: 'var(--status-info-bg)',
              border: '1px solid var(--status-info-border)',
              borderRadius: 6,
            }}
            data-testid={`template-detail-coach-notes-${session.id}`}
          >
            <Group gap={6} wrap="nowrap" align="flex-start">
              <ClipboardList size={13} color="var(--status-info-text)" style={{ marginTop: 2, flexShrink: 0 }} />
              <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                <Text size="xs" fw={600} style={{ color: 'var(--status-info-text)' }}>
                  Coach Focus
                </Text>
                <Text size="xs" style={{ color: 'var(--color-text-primary)', overflowWrap: 'anywhere' }}>
                  {trimmedCoachNotes}
                </Text>
              </Stack>
            </Group>
          </Box>
        )}

        {activeExercises.map((ex, exIdx) => (
          <ExercisePreviewRow key={`${selectedOption}-${exIdx}`} exercise={ex} />
        ))}
      </Stack>
    </Paper>
  )
}

export const SessionGrid: React.FC<Props> = ({ template }) => {
  const weeks = [...new Set(template.sessions.map(s => s.week_number || 0))].sort((a, b) => a - b)

  return (
    <Stack gap="xl">
      {weeks.map(week => {
        const weekSessions = template.sessions
          .filter(s => s.week_number === week)
          .sort((a, b) => (a.day_index || 0) - (b.day_index || 0))

        return (
          <Stack key={week} gap="sm">
            <Text fw={700} size="lg">Week {week}</Text>
            <SimpleGrid cols={{ base: 1, md: 2, lg: 3 }}>
              {weekSessions.map((session, idx) => (
                <SessionCard key={session.id || idx} session={session} />
              ))}
            </SimpleGrid>
          </Stack>
        )
      })}
    </Stack>
  )
}
