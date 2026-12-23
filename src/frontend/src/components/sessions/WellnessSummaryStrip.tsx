import { useState } from 'react'
import { Box, Button, Collapse, Group, Select, Slider, Stack, Switch, Text, Textarea } from '@mantine/core'
import { ChevronDown, HeartPulse } from 'lucide-react'
import type { LastMealTiming, SessionWellness, WellnessScoreKey } from '@powerlifting/types'
import { fromDisplayBodyweight, toDisplayBodyweight } from '@/utils/units'
import { isValidRpe } from '@/utils/sessionSets'
import {
  LAST_MEAL_LABEL,
  LAST_MEAL_OPTIONS,
  LAST_MEAL_TOOLTIP,
  WELLNESS_SCORE_FIELDS,
  parseLastMealValue,
  wellnessAverage,
} from '@/utils/wellness'
import DraftNumberInput from './DraftNumberInput'
import WellnessMetricTooltip from './WellnessMetricTooltip'

export { wellnessAverage }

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
  onWellnessChange: (field: WellnessScoreKey, value: number) => void
  onLastMealChange: (lastMeal: LastMealTiming | undefined) => void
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
  onLastMealChange,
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
              <Stack gap="sm">
                <Text size="xs" c="dimmed">
                  All numeric scores run from 1 (worst) to 5 (best), including soreness and stress.
                </Text>
                {WELLNESS_SCORE_FIELDS.map((field) => (
                  <Box key={field.key}>
                    <Group justify="space-between" mb={2}>
                      <Group gap={4} align="center">
                        <Text size="xs" c="dimmed">{field.label}</Text>
                        <WellnessMetricTooltip
                          label={field.label}
                          description={field.tooltip}
                          testId={`session-wellness-tooltip-${field.key}`}
                        />
                      </Group>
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
                ))}
                <Box>
                  <Group gap={4} align="center" mb={4}>
                    <Text size="xs" c="dimmed">{LAST_MEAL_LABEL}</Text>
                    <WellnessMetricTooltip
                      label={LAST_MEAL_LABEL}
                      description={LAST_MEAL_TOOLTIP}
                      testId="session-wellness-tooltip-last-meal"
                    />
                  </Group>
                  <Select
                    value={wellness.last_meal ?? ''}
                    onChange={(value) => onLastMealChange(parseLastMealValue(value))}
                    data={LAST_MEAL_OPTIONS}
                    placeholder="Not recorded (blank)"
                    size="sm"
                    allowDeselect={false}
                    description="Full meal before training (not a snack). Excluded from numeric wellness average."
                    disabled={readOnly}
                    data-testid="session-wellness-last-meal"
                  />
                </Box>
              </Stack>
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
