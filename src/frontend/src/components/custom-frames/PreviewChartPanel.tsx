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
import type { FrameExecutionResult } from '@/api/customFrames'

interface PreviewChartPanelProps {
  result: FrameExecutionResult | null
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

export function PreviewChartPanel({ result }: PreviewChartPanelProps) {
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
          <Text fw={500}>No Tier-1 preview yet</Text>
          <Text fz="xs" c="dimmed" ta="center" maw={460}>
            Fork a built-in starter formula or edit the frame code above, then click Run Tier-1 Preview
            to execute inside the isolated Lambda microVM over your authorized semantic slice.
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
          <Group gap="xs">
            <Text fw={600}>Tier-1 Live Preview</Text>
            <Badge size="xs" variant="light" color="blue">{result.execution_ms.toFixed(0)} ms</Badge>
            <Badge size="xs" variant="outline" color="gray">hash {result.definition_hash.slice(0, 10)}</Badge>
          </Group>
          <Group gap="xs">
            <Badge size="xs" variant="light" color="teal">RPE table: {result.rpe_table}</Badge>
            <Badge size="xs" variant="light" color="gray">
              {result.row_counts?.sets ?? 0} sets · {result.row_counts?.weekly_loads ?? 0} weeks
            </Badge>
          </Group>
        </Group>

        {summaryEntries.length > 0 && (
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
            {summaryEntries.map(([key, value]) => (
              <Paper key={key} withBorder p="xs" radius="sm">
                <Text fz={11} c="dimmed" tt="uppercase">{key.replace(/_/g, ' ')}</Text>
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
              <Text fz="sm" c="dimmed">Frame returned zero series points for current training records.</Text>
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
              Quick Single-Athlete Next-Week Check (delta e1RM%)
            </Text>
            {corr.status !== 'ok' ? (
              <Text fz="xs" c="dimmed">
                Need at least 4 aligned weeks with completed sets ({corr.sample_size} found).
              </Text>
            ) : (
              <SimpleGrid cols={3} spacing="xs">
                <Stack gap={0}>
                  <Text fz={11} c="dimmed">Spearman rho</Text>
                  <Text fw={700} fz="md">{formatMetric(corr.spearman_rho)}</Text>
                </Stack>
                <Stack gap={0}>
                  <Text fz={11} c="dimmed">Pearson r</Text>
                  <Text fw={700} fz="md">{formatMetric(corr.pearson_r)}</Text>
                </Stack>
                <Stack gap={0}>
                  <Text fz={11} c="dimmed">Hit Rate</Text>
                  <Text fw={700} fz="md">
                    {corr.next_week_hit_rate !== null ? `${(corr.next_week_hit_rate * 100).toFixed(1)}%` : 'N/A'}
                  </Text>
                </Stack>
              </SimpleGrid>
            )}
          </Paper>

          <Paper withBorder p="sm" radius="sm">
            <Text fw={600} fz="xs" tt="uppercase" c="dimmed" mb="xs">
              Parameter Sensitivity Impacts (±{Math.round((result.sensitivity?.delta ?? 0.1) * 100)}%)
            </Text>
            {!result.sensitivity || result.sensitivity.parameter_impacts.length === 0 ? (
              <Text fz="xs" c="dimmed">Enable sensitivity sweep to measure parameter perturbation.</Text>
            ) : (
              <Table fz="xs" horizontalSpacing="xs" verticalSpacing={4}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Parameter</Table.Th>
                    <Table.Th>Perturbed Range</Table.Th>
                    <Table.Th>Max Shift</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {result.sensitivity.parameter_impacts.map((imp) => (
                    <Table.Tr key={imp.parameter}>
                      <Table.Td>{imp.parameter}</Table.Td>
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
