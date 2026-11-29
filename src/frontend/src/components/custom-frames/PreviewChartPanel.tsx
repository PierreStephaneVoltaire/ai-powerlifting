import { useMemo } from 'react'
import { Badge, Box, Group, Paper, SimpleGrid, Stack, Table, Text } from '@mantine/core'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { FrameExecutionResult, ParameterSpec } from '@/api/customFrames'
import { formatRpeTable, formatSummaryKey } from './labels'

interface PreviewChartPanelProps {
  result: FrameExecutionResult | null
  parameters: ParameterSpec[]
}

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--mantine-color-body)',
  border: '1px solid var(--mantine-color-default-border)',
  color: 'var(--mantine-color-text)',
}

const AXIS_PROPS = {
  tick: { fill: 'var(--mantine-color-dimmed)', fontSize: 11 },
  axisLine: { stroke: 'var(--mantine-color-default-border)' },
  tickLine: { stroke: 'var(--mantine-color-default-border)' },
}

function formatMetric(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A'
  return `${value.toFixed(3)}${suffix}`
}

export function PreviewChartPanel({ result, parameters }: PreviewChartPanelProps) {
  const paramLabelMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const param of parameters) {
      map.set(param.name, param.label)
    }
    return map
  }, [parameters])

  const chartData = useMemo(() => {
    if (!result) return []
    const band = result.sensitivity?.band ?? []
    return result.series.map((point, idx) => {
      const env = band[idx]
      return {
        label: point.date || point.week || `#${idx + 1}`,
        value: point.value,
        lower: env ? env.lower : point.value,
        upper: env ? env.upper : point.value,
        bandRange: env ? [env.lower, env.upper] : [point.value, point.value],
        zone: point.zone ?? '',
      }
    })
  }, [result])

  if (!result) {
    return (
      <Paper withBorder p="lg" className="if-card">
        <Stack align="center" gap="xs" py="md">
          <Text fw={500}>No preview yet</Text>
          <Text fz="xs" c="dimmed" ta="center" maw={460}>
            Pick a built-in starter or adjust the formula settings above, then click Preview Metric
            to calculate it from your training history.
          </Text>
        </Stack>
      </Paper>
    )
  }

  const corr = result.quick_correlation
  const summaryEntries = Object.entries(result.summary || {})

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Text fw={600}>Live Preview</Text>
          <Group gap="xs">
            <Badge size="xs" variant="light" color="teal">RPE table: {formatRpeTable(result.rpe_table)}</Badge>
            <Badge size="xs" variant="light" color="gray">
              {result.row_counts?.sets ?? 0} sets · {result.row_counts?.weekly_loads ?? 0} weeks
            </Badge>
          </Group>
        </Group>

        {summaryEntries.length > 0 && (
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
            {summaryEntries.map(([key, value]) => (
              <Paper key={key} withBorder p="xs" radius="sm">
                <Text fz={11} c="dimmed" tt="uppercase">{formatSummaryKey(key)}</Text>
                <Text fw={700} fz="lg">
                  {typeof value === 'number' ? value.toFixed(2) : String(value ?? '—')}
                </Text>
              </Paper>
            ))}
          </SimpleGrid>
        )}

        <Box h={300}>
          {chartData.length === 0 ? (
            <Stack align="center" justify="center" h="100%">
              <Text fz="sm" c="dimmed">Not enough logged training data yet to chart this metric.</Text>
            </Stack>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--mantine-color-default-border)" opacity={0.4} />
                <XAxis dataKey="label" {...AXIS_PROPS} />
                <YAxis {...AXIS_PROPS} />
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} />
                <Legend />
                {result.sensitivity && (
                  <Area
                    type="monotone"
                    dataKey="bandRange"
                    name={`±${Math.round(result.sensitivity.delta * 100)}% Sensitivity Band`}
                    fill="#3b82f6"
                    fillOpacity={0.18}
                    stroke="none"
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="value"
                  name="Custom Metric"
                  stroke="#3b82f6"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </Box>

        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
          <Paper withBorder p="sm" radius="sm">
            <Text fw={600} fz="xs" tt="uppercase" c="dimmed" mb="xs">
              Next-Week Strength Check
            </Text>
            {corr.status !== 'ok' ? (
              <Text fz="xs" c="dimmed">
                Need at least 4 weeks with completed working sets ({corr.sample_size} found).
              </Text>
            ) : (
              <SimpleGrid cols={3} spacing="xs">
                <Stack gap={0}>
                  <Text fz={11} c="dimmed">Rank correlation</Text>
                  <Text fw={700} fz="md">{formatMetric(corr.spearman_rho)}</Text>
                </Stack>
                <Stack gap={0}>
                  <Text fz={11} c="dimmed">Linear correlation</Text>
                  <Text fw={700} fz="md">{formatMetric(corr.pearson_r)}</Text>
                </Stack>
                <Stack gap={0}>
                  <Text fz={11} c="dimmed">Direction accuracy</Text>
                  <Text fw={700} fz="md">
                    {corr.next_week_hit_rate !== null ? `${(corr.next_week_hit_rate * 100).toFixed(1)}%` : 'N/A'}
                  </Text>
                </Stack>
              </SimpleGrid>
            )}
          </Paper>

          <Paper withBorder p="sm" radius="sm">
            <Text fw={600} fz="xs" tt="uppercase" c="dimmed" mb="xs">
              Slider Sensitivity (±{Math.round((result.sensitivity?.delta ?? 0.1) * 100)}%)
            </Text>
            {!result.sensitivity || result.sensitivity.parameter_impacts.length === 0 ? (
              <Text fz="xs" c="dimmed">Turn on the sensitivity band to see how sensitive this metric is to small slider changes.</Text>
            ) : (
              <Table fz="xs" horizontalSpacing="xs" verticalSpacing={4}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Slider</Table.Th>
                    <Table.Th>Tested Range</Table.Th>
                    <Table.Th>Max Change</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {result.sensitivity.parameter_impacts.map((imp) => (
                    <Table.Tr key={imp.parameter}>
                      <Table.Td>{paramLabelMap.get(imp.parameter) ?? imp.parameter.replace(/_/g, ' ')}</Table.Td>
                      <Table.Td>{imp.low_value.toFixed(2)} – {imp.high_value.toFixed(2)}</Table.Td>
                      <Table.Td>{imp.max_abs_shift.toFixed(3)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </Paper>
        </SimpleGrid>
      </Stack>
    </Paper>
  )
}
