import { Alert, Badge, Button, Group, Paper, Progress, SimpleGrid, Stack, Table, Text } from '@mantine/core'
import { AlertTriangle, Flame, RefreshCw } from 'lucide-react'
import type { BacktestJobRecord } from '@/api/customFrames'

interface BacktestReportCardPanelProps {
  savedMetricId: string | null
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

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Flame size={16} />
            <Text fw={600}>Tier-2 Batch Backtest & Cohort Report Card (Apache Spark)</Text>
            {job && <Badge color={statusColor(job.status)} variant="light">{job.status}</Badge>}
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
              Run Full Backtest (Spark)
            </Button>
          </Group>
        </Group>

        {!savedMetricId && (
          <Text fz="xs" c="dimmed">
            Save an immutable metric version first to launch a rolling-origin Spark backtest against your full training history.
          </Text>
        )}

        {savedMetricId && !job && (
          <Text fz="xs" c="dimmed">
            Ready to score <Text span fw={600}>{savedMetricId} v{savedVersion ?? 1}</Text> across unseen next-week outcomes
            (delta e1RM%, RPE drift, failed-set rate) with a 20-week holdout split and ±0.15 AI glossary prior sensitivity sweep.
          </Text>
        )}

        {isActive && (
          <Stack gap="xs">
            <Text fz="xs" c="dimmed">
              Job <Text span fw={600}>{job.job_id}</Text> is {job.status} on EMR Serverless Flex...
            </Text>
            <Progress value={job.status === 'running' ? 65 : 25} animated color="orange" />
          </Stack>
        )}

        {job?.status === 'failed' && (
          <Alert color="red" variant="light" title="Backtest job failed">
            <Text fz="xs">{job.error || 'Unknown Spark execution failure'}</Text>
          </Alert>
        )}

        {card && (
          <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
              <Group gap="xs">
                <Badge size="md" color={verdictColor(card.verdict.grade)} variant="filled">
                  Verdict: {card.verdict.grade.replace(/_/g, ' ')}
                </Badge>
                <Badge size="sm" variant="light" color="blue">
                  v{card.version} · {card.definition_hash.slice(0, 10)}
                </Badge>
                <Badge size="sm" variant="outline" color="gray">
                  RPE: {card.rpe_table}
                </Badge>
              </Group>
              <Text fz="xs" c="dimmed">{new Date(card.generated_at).toLocaleString()}</Text>
            </Group>

            <Text fz="sm">{card.verdict.summary}</Text>

            {card.holdout_split.holdout_warning && (
              <Alert color="yellow" variant="light" icon={<AlertTriangle size={16} />} title="Holdout Split Warning">
                <Text fz="xs">{card.holdout_split.holdout_warning}</Text>
              </Alert>
            )}

            <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">NEXT-WEEK HIT RATE</Text>
                <Text fz="xl" fw={700}>{fmtPct(card.verdict.next_week_hit_rate)}</Text>
              </Paper>
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">HOLDOUT SPEARMAN RHO</Text>
                <Text fz="xl" fw={700}>{fmtNum(card.verdict.holdout_spearman_rho)}</Text>
              </Paper>
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">HOLDOUT SPLIT</Text>
                <Text fz="xl" fw={700}>
                  {card.holdout_split.train_weeks}w / {card.holdout_split.holdout_weeks}w
                </Text>
                <Text fz={11} c="dimmed">
                  {card.holdout_split.holdout_start ?? '—'} → {card.holdout_split.holdout_end ?? '—'}
                </Text>
              </Paper>
              <Paper withBorder p="sm" radius="sm">
                <Text fz={11} c="dimmed">±{card.prior_sensitivity.delta.toFixed(2)} PRIOR STABILITY</Text>
                <Text fz="xl" fw={700} tt="capitalize">{card.prior_sensitivity.stability_grade}</Text>
                <Text fz={11} c="dimmed">
                  rho spread: {fmtNum(card.prior_sensitivity.rho_spread)}
                </Text>
              </Paper>
            </SimpleGrid>

            <Table striped fz="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Target Outcome</Table.Th>
                  <Table.Th>Overall rho</Table.Th>
                  <Table.Th>Train rho</Table.Th>
                  <Table.Th>Holdout rho</Table.Th>
                  <Table.Th>Holdout Hit Rate</Table.Th>
                  <Table.Th>Drift</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {Object.entries(card.outcomes).map(([target, stats]) => (
                  <Table.Tr key={target}>
                    <Table.Td fw={500}>{target}</Table.Td>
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
                  ±{card.prior_sensitivity.delta.toFixed(2)} AI Glossary Prior Sensitivity Sweep
                </Text>
                <Table fz="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Prior Shift</Table.Th>
                      <Table.Th>Spearman rho</Table.Th>
                      <Table.Th>Next-Week Hit Rate</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {card.prior_sensitivity.runs.map((run) => (
                      <Table.Tr key={run.prior_shift}>
                        <Table.Td>{run.prior_shift > 0 ? `+${run.prior_shift}` : run.prior_shift}</Table.Td>
                        <Table.Td>{fmtNum(run.spearman_rho)}</Table.Td>
                        <Table.Td>{fmtPct(run.next_week_hit_rate)}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Paper>

              <Paper withBorder p="sm" radius="sm">
                <Text fw={600} fz="xs" tt="uppercase" c="dimmed" mb="xs">
                  OpenPowerlifting Cohort Comparison
                </Text>
                {card.cohort_comparison.status !== 'ok' ? (
                  <Text fz="xs" c="dimmed">
                    Cohort comparison status: {card.cohort_comparison.status.replace(/_/g, ' ')}.
                  </Text>
                ) : (
                  <Stack gap={6}>
                    <Group gap="xs">
                      <Badge size="xs" variant="light">n = {card.cohort_comparison.sample_size.toLocaleString()}</Badge>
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
                          <Text fz={11} c="dimmed">{field.replace(/_kg$/, '')}</Text>
                          <Text fw={600} fz="sm">{pct !== null ? `P${pct.toFixed(1)}` : 'N/A'}</Text>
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
