import { Alert, Badge, Button, Group, Paper, Progress, SimpleGrid, Stack, Table, Text } from '@mantine/core'
import { AlertTriangle, Flame, RefreshCw } from 'lucide-react'
import type { BacktestJobRecord } from '@/api/customFrames'
import {
  formatCohortField,
  formatOutcomeName,
  formatRpeTable,
  formatVerdictGrade,
} from './labels'

interface BacktestReportCardPanelProps {
  savedMetricId: string | null
  savedMetricName: string
  savedVersion: number | null
  job: BacktestJobRecord | null
  canWrite: boolean
  starting: boolean
  polling: boolean
  onStartBacktest: () => void
  onRefreshJob: () => void
}

function verdictColor(grade: string): string {
  if (grade === 'promising') return 'green'
  if (grade === 'weak_signal') return 'yellow'
  if (grade === 'noisy') return 'orange'
  return 'gray'
}

function statusColor(status: string): string {
  if (status === 'succeeded') return 'green'
  if (status === 'failed' || status === 'cancelled') return 'red'
  if (status === 'running') return 'blue'
  return 'yellow'
}

function statusLabel(status: string): string {
  if (status === 'queued') return 'Queued'
  if (status === 'running') return 'Running'
  if (status === 'succeeded') return 'Complete'
  if (status === 'failed') return 'Failed'
  if (status === 'cancelled') return 'Cancelled'
  return status
}

function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A'
  return `${(val * 100).toFixed(1)}%`
}

function fmtNum(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A'
  return val.toFixed(3)
}

export function BacktestReportCardPanel({
  savedMetricId,
  savedMetricName,
  savedVersion,
  job,
  canWrite,
  starting,
  polling,
  onStartBacktest,
  onRefreshJob,
}: BacktestReportCardPanelProps) {
  const card = job?.report_card ?? null
  const isActive = job !== null && (job.status === 'queued' || job.status === 'running')
  const metricLabel = savedMetricName.trim() || 'this metric'

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Flame size={16} />
            <Text fw={600}>Backtest</Text>
            {job && <Badge color={statusColor(job.status)} variant="light">{statusLabel(job.status)}</Badge>}
          </Group>
          <Group gap="xs">
            {isActive && (
              <Button
                size="xs"
                variant="subtle"
                leftSection={<RefreshCw size={13} />}
                loading={polling}
                onClick={onRefreshJob}
              >
                Refresh Status
              </Button>
            )}
            <Button
              size="xs"
              color="orange"
              leftSection={<Flame size={14} />}
              loading={starting}
              disabled={!canWrite || !savedMetricId}
              onClick={onStartBacktest}
            >
              Run Full Backtest
            </Button>
          </Group>
        </Group>

        {!savedMetricId && (
          <Text fz="xs" c="dimmed">
            Save a version of this metric first to test how well it tracks your full training history.
          </Text>
        )}

        {savedMetricId && !job && (
          <Text fz="xs" c="dimmed">
            Ready to test <Text span fw={600}>{metricLabel} (v{savedVersion ?? 1})</Text> against next-week strength changes,
            RPE drift, and missed-set rates across your recent history, plus check stability against exercise fatigue estimates.
          </Text>
        )}

        {isActive && (
          <Stack gap="xs">
            <Text fz="xs" c="dimmed">
              {job.status === 'running'
                ? 'Testing this metric against your full training history...'
                : 'Queued — waiting to run full-history backtest...'}
            </Text>
            <Progress value={job.status === 'running' ? 65 : 25} animated color="orange" />
          </Stack>
        )}

        {job?.status === 'failed' && (
          <Alert color="red" variant="light" title="Backtest failed">
            <Text fz="xs">{job.error || 'Could not complete the backtest. Please try again.'}</Text>
          </Alert>
        )}

        {card && (
          <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
              <Group gap="xs">
                <Badge size="md" color={verdictColor(card.verdict.grade)} variant="filled">
                  Verdict: {formatVerdictGrade(card.verdict.grade)}
                </Badge>
                <Badge size="sm" variant="light" color="blue">
                  Version {card.version}
                </Badge>
                <Badge size="sm" variant="outline" color="gray">
                  RPE table: {formatRpeTable(card.rpe_table)}
                </Badge>
              </Group>
              <Text fz="xs" c="dimmed">{new Date(card.generated_at).toLocaleString()}</Text>
            </Group>

            <Text fz="sm">{card.verdict.summary}</Text>

            {card.holdout_split.holdout_warning && (
              <Alert color="yellow" variant="light" icon={<AlertTriangle size={16} />} title="Limited test window">
                <Text fz="xs">{card.holdout_split.holdout_warning}</Text>
              </Alert>
            )}

            <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">NEXT-WEEK ACCURACY</Text>
                <Text fz="xl" fw={700}>{fmtPct(card.verdict.next_week_hit_rate)}</Text>
              </Paper>
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">RECENT CORRELATION</Text>
                <Text fz="xl" fw={700}>{fmtNum(card.verdict.holdout_spearman_rho)}</Text>
              </Paper>
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">HISTORY SPLIT</Text>
                <Text fz="xl" fw={700}>
                  {card.holdout_split.train_weeks}w / {card.holdout_split.holdout_weeks}w
                </Text>
                <Text fz={11} c="dimmed">
                  {card.holdout_split.holdout_start ?? '—'} → {card.holdout_split.holdout_end ?? '—'}
                </Text>
              </Paper>
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">STABILITY</Text>
                <Text fz="xl" fw={700} tt="capitalize">{card.prior_sensitivity.stability_grade}</Text>
                <Text fz={11} c="dimmed">
                  Spread: {fmtNum(card.prior_sensitivity.rho_spread)}
                </Text>
              </Paper>
            </SimpleGrid>

            <Table striped fz="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Tracked Outcome</Table.Th>
                  <Table.Th>Overall</Table.Th>
                  <Table.Th>Earlier Weeks</Table.Th>
                  <Table.Th>Recent Weeks</Table.Th>
                  <Table.Th>Recent Accuracy</Table.Th>
                  <Table.Th>Drift</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {Object.entries(card.outcomes).map(([target, stats]) => (
                  <Table.Tr key={target}>
                    <Table.Td fw={500}>{formatOutcomeName(target)}</Table.Td>
                    <Table.Td>{fmtNum(stats.spearman_rho)}</Table.Td>
                    <Table.Td>{fmtNum(stats.train_spearman_rho)}</Table.Td>
                    <Table.Td>{fmtNum(stats.holdout_spearman_rho)}</Table.Td>
                    <Table.Td>{fmtPct(stats.holdout_hit_rate)}</Table.Td>
                    <Table.Td>{fmtNum(stats.calibration_drift)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>

            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
              <Paper withBorder p="sm" radius="sm">
                <Text fw={600} fz="xs" tt="uppercase" c="dimmed" mb="xs">
                  Fatigue Estimate Sensitivity
                </Text>
                <Table fz="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Estimate Shift</Table.Th>
                      <Table.Th>Correlation</Table.Th>
                      <Table.Th>Next-Week Accuracy</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {card.prior_sensitivity.runs.map((run) => (
                      <Table.Tr key={run.prior_shift}>
                        <Table.Td>{run.prior_shift > 0 ? `+${Math.round(run.prior_shift * 100)}%` : `${Math.round(run.prior_shift * 100)}%`}</Table.Td>
                        <Table.Td>{fmtNum(run.spearman_rho)}</Table.Td>
                        <Table.Td>{fmtPct(run.next_week_hit_rate)}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Paper>

              <Paper withBorder p="sm" radius="sm">
                <Text fw={600} fz="xs" tt="uppercase" c="dimmed" mb="xs">
                  Peer Comparison
                </Text>
                {card.cohort_comparison.status !== 'ok' ? (
                  <Text fz="xs" c="dimmed">
                    Peer comparison unavailable for this run ({card.cohort_comparison.status.replace(/_/g, ' ')}).
                  </Text>
                ) : (
                  <Stack gap={6}>
                    <Group gap="xs">
                      <Badge size="xs" variant="light">{card.cohort_comparison.sample_size.toLocaleString()} lifters</Badge>
                      {card.cohort_comparison.cohort_filters?.dots_band && (
                        <Badge size="xs" variant="outline">DOTS {card.cohort_comparison.cohort_filters.dots_band}</Badge>
                      )}
                      {card.cohort_comparison.fallback_broadened && (
                        <Badge size="xs" color="yellow" variant="light">Broadened class match</Badge>
                      )}
                    </Group>
                    <SimpleGrid cols={3} spacing="xs">
                      {Object.entries(card.cohort_comparison.percentiles).map(([field, pct]) => (
                        <Stack key={field} gap={0}>
                          <Text fz={11} c="dimmed">{formatCohortField(field)}</Text>
                          <Text fw={600} fz="sm">{pct !== null ? `${pct.toFixed(1)}th pct` : 'N/A'}</Text>
                        </Stack>
                      ))}
                    </SimpleGrid>
                  </Stack>
                )}
              </Paper>
            </SimpleGrid>
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}
