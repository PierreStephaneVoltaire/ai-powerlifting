import { Accordion, Anchor, Badge, Group, Paper, Stack, Text } from '@mantine/core'
import { AlertTriangle } from 'lucide-react'
import type { AnalyticsAlert } from '@/api/analytics'

const SEVERITY_META: Record<AnalyticsAlert['severity'], { color: string; label: string }> = {
  warning: { color: 'red', label: 'Warning' },
  caution: { color: 'yellow', label: 'Caution' },
  info: { color: 'blue', label: 'Info' },
}

const SOURCE_LABELS: Record<AnalyticsAlert['source'], string> = {
  acwr: 'Workload Ratio',
  fatigue: 'Fatigue',
  readiness: 'Readiness',
  projection: 'Projection',
  specificity: 'Specificity',
  banister: 'Fitness & Form',
  decoupling: 'Strength vs Fatigue',
  monotony: 'Monotony',
}

const SOURCE_FORMULAS: Partial<Record<AnalyticsAlert['source'], string>> = {
  acwr: 'acwr',
  fatigue: 'fatigue_index',
  readiness: 'readiness_score',
  projection: 'competition_projection',
  specificity: 'specificity_ratio',
  banister: 'banister_ffm',
  decoupling: 'decoupling',
  monotony: 'monotony_strain',
}

const DETAIL_KEY_LABELS: Record<string, string> = {
  fatigue_index: 'Fatigue index',
  previous_window: 'Previous window',
  delta: 'Change',
  acwr_composite: 'Composite ratio',
  phase_intent: 'Phase intent',
  readiness_score: 'Readiness score',
  tsb: 'Form (TSB)',
  ctl: 'Fitness (CTL)',
  atl: 'Fatigue (ATL)',
  monotony: 'Monotony',
  strain_index: 'Strain index',
  narrow: 'Narrow specificity',
  broad: 'Broad specificity',
  expected_narrow: 'Expected narrow',
  expected_broad: 'Expected broad',
  weeks_to_comp: 'Weeks to meet',
}

function formatAlertDetail(raw: string): string {
  const parts = raw.split(',').map(part => part.trim()).filter(Boolean)
  if (parts.length === 0) return raw
  const formatted = parts.map((part) => {
    const eqIndex = part.indexOf('=')
    if (eqIndex <= 0) return part
    const key = part.slice(0, eqIndex).trim()
    const value = part.slice(eqIndex + 1).trim()
    const label = DETAIL_KEY_LABELS[key] ?? key.replace(/_/g, ' ').replace(/^\w/, ch => ch.toUpperCase())
    return `${label}: ${value}`
  })
  return formatted.join(' · ')
}

interface AlertsStripProps {
  alerts: AnalyticsAlert[]
}

export function AlertsStrip({ alerts }: AlertsStripProps) {
  if (!alerts.length) return null

  return (
    <Paper
      withBorder
      p="md"
      className="if-card"
      style={{ borderColor: 'var(--status-info-border)' }}
    >
      <Group gap="xs" mb="sm">
        <AlertTriangle size={18} />
        <Text fw={600} c="var(--text-primary)">Coaching Alerts</Text>
        <span className="if-pill if-pill-info">{alerts.length}</span>
      </Group>
      <Text fz="sm" c="dimmed" mb="md">
        Key signals and coaching notes from your recent training.
      </Text>

      <Accordion multiple variant="separated">
        {alerts.map((alert, index) => {
          const severity = SEVERITY_META[alert.severity]
          const formulaId = SOURCE_FORMULAS[alert.source]
          return (
            <Accordion.Item key={`${alert.source}-${index}`} value={`${alert.source}-${index}`}>
              <Accordion.Control>
                <Group justify="space-between" wrap="nowrap" align="flex-start">
                  <Stack gap={4} style={{ flex: 1 }}>
                    <Group gap="xs" wrap="wrap">
                      <Badge variant="light" color={severity.color} size="sm">{severity.label}</Badge>
                      <span className="if-pill if-pill-neutral">{SOURCE_LABELS[alert.source]}</span>
                    </Group>
                    <Text fw={600} fz="sm">
                      {alert.message}
                    </Text>
                  </Stack>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap="xs">
                  <Text
                    fz="xs"
                    c="dimmed"
                    p="sm"
                    style={{
                      borderRadius: 'var(--mantine-radius-sm)',
                      background: 'var(--mantine-color-default-hover)',
                      wordBreak: 'break-word',
                    }}
                  >
                    {formatAlertDetail(alert.raw_detail)}
                  </Text>
                  {formulaId && (
                    <Anchor href={`#formula-${formulaId}`} fz="sm" fw={600}>
                      Open formula reference
                    </Anchor>
                  )}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          )
        })}
      </Accordion>
    </Paper>
  )
}
