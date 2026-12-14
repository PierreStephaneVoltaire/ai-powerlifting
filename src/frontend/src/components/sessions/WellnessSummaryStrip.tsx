import { useState } from 'react'
import { Box, Button, Collapse, Group, Slider, Stack, Switch, Text, Textarea } from '@mantine/core'
import { ChevronDown, HeartPulse } from 'lucide-react'
import type { SessionWellness } from '@powerlifting/types'
import { fromDisplayBodyweight, toDisplayBodyweight } from '@/utils/units'
import { isValidRpe } from '@/utils/sessionSets'
import DraftNumberInput from './DraftNumberInput'

const WELLNESS_FIELDS: Array<{ key: keyof Omit<SessionWellness, 'recorded_at'>; label: string }> = [
  { key: 'sleep', label: 'Sleep' },
  { key: 'soreness', label: 'Soreness' },
  { key: 'mood', label: 'Mood' },
  { key: 'stress', label: 'Stress' },
  { key: 'energy', label: 'Energy' },
]

export function wellnessAverage(wellness?: SessionWellness | null): number | null {
  if (!wellness) return null
  const values = WELLNESS_FIELDS.map(({ key }) => wellness[key]).filter((value) => typeof value === 'number') as number[]
  if (!values.length) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

interface WellnessSummaryStripProps {
  exerciseCount: number
  setCount: number
  wellness?: SessionWellness | null
  bodyWeightKg: number | null
  sessionRpe: number | null
  notes: string
  unit: 'kg' | 'lb'
  readOnly: boolean
  onWellnessToggle: (enabled: boolean) => void
  onWellnessChange: (field: keyof Omit<SessionWellness, 'recorded_at'>, value: number) => void
  onBodyWeightChange: (kg: number | null) => void
  onRpeChange: (rpe: number | null) => void
  onNotesChange: (notes: string) => void
}

export default function WellnessSummaryStrip({
  exerciseCount,
  setCount,
  wellness,
  bodyWeightKg,
  sessionRpe,
  notes,
  unit,
  readOnly,
  onWellnessToggle,
  onWellnessChange,
  onBodyWeightChange,
  onRpeChange,
  onNotesChange,
}: WellnessSummaryStripProps) {
  const [open, setOpen] = useState(false)
  const average = wellnessAverage(wellness)

  return (
    <Box data-testid="session-wellness-strip">
      <div className="if-wellness-strip">
        <span className="if-wellness-strip-label">{exerciseCount} exercises · {setCount} sets</span>
        <span className="if-wellness-strip-divider" />
        <span className="if-wellness-strip-label">Wellness</span>
        <span className="if-wellness-strip-value">{average === null ? '—' : `${average.toFixed(1)}/5`}</span>
        <span className="if-wellness-strip-divider" />
        <span className="if-wellness-strip-label">BW</span>
        <span className="if-wellness-strip-value">
          {bodyWeightKg ? `${toDisplayBodyweight(bodyWeightKg, unit).toFixed(1)} ${unit}` : '—'}
        </span>
        <span className="if-wellness-strip-divider" />
        <span className="if-wellness-strip-label">RPE</span>
        <span className="if-wellness-strip-value">{sessionRpe ?? '—'}</span>
        <Button
          size="compact-xs"
          variant="subtle"
          ml="auto"
          rightSection={<ChevronDown size={12} className="if-exercise-collapse" data-collapsed={!open} />}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          data-testid="session-wellness-edit"
        >
          Edit
        </Button>
      </div>
      <Collapse expanded={open}>
        <Box p="12px 16px" style={{ border: '1px solid var(--border-subtle)', borderTop: 0, borderRadius: '0 0 8px 8px' }}>
          <Stack gap="sm">
            <Group justify="space-between" align="center">
              <Group gap="xs">
                <HeartPulse size={14} />
                <Text size="xs" fw={500}>Subjective wellness</Text>
              </Group>
              <Switch
                size="xs"
                label="Record"
                checked={Boolean(wellness)}
                onChange={(event) => onWellnessToggle(event.currentTarget.checked)}
                disabled={readOnly}
                data-testid="session-wellness-toggle"
              />
            </Group>
            {wellness ? (
              WELLNESS_FIELDS.map((field) => (
                <Box key={field.key}>
                  <Group justify="space-between" mb={2}>
                    <Text size="xs" c="dimmed">{field.label}</Text>
                    <Text size="xs" fw={500} className="if-num">{wellness[field.key] ?? 3}/5</Text>
                  </Group>
                  <Slider
                    value={wellness[field.key] ?? 3}
                    onChange={(value) => onWellnessChange(field.key, value)}
                    min={1}
                    max={5}
                    step={1}
                    size="sm"
                    color={field.key === 'soreness' || field.key === 'stress' ? 'orange' : 'blue'}
                    disabled={readOnly}
                    data-testid={`session-wellness-${field.key}`}
                  />
                </Box>
              ))
            ) : (
              <Text size="xs" c="dimmed">No wellness captured for this session.</Text>
            )}
            <Group grow align="flex-end">
              <Box>
                <Text className="if-small-label">Session RPE</Text>
                <DraftNumberInput
                  value={sessionRpe}
                  onValueChange={onRpeChange}
                  isValid={isValidRpe}
                  placeholder="1-10"
                  size="sm"
                  classNames={{ input: 'if-control-input' }}
                  disabled={readOnly}
                  data-testid="session-rpe"
                />
              </Box>
              <Box>
                <Text className="if-small-label">Body Weight ({unit})</Text>
                <DraftNumberInput
                  value={bodyWeightKg}
                  onValueChange={onBodyWeightChange}
                  isValid={(value) => value > 0}
                  toDisplay={(kg) => toDisplayBodyweight(kg, unit)}
                  fromDisplay={(value) => fromDisplayBodyweight(value, unit)}
                  placeholder={unit}
                  size="sm"
                  classNames={{ input: 'if-control-input' }}
                  disabled={readOnly}
                  data-testid="session-body-weight"
                />
              </Box>
            </Group>
            <Box>
              <Text className="if-small-label">Session notes</Text>
              <Textarea
                value={notes}
                onChange={(event) => onNotesChange(event.currentTarget.value)}
                placeholder="How did the session feel?"
                autosize
                minRows={1}
                maxRows={4}
                size="sm"
                className="if-exercise-notes"
                disabled={readOnly}
                data-testid="session-notes"
              />
            </Box>
          </Stack>
        </Box>
      </Collapse>
    </Box>
  )
}
