import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Brain,
  CheckCircle,
  Database,
  Download,
  Eye,
  GitCompare,
  History,
  MoreHorizontal,
  RefreshCw,
  Save,
  Trophy,
} from 'lucide-react'
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Center,
  Checkbox,
  Group,
  Loader,
  Menu,
  TextInput,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { useProgramStore } from '@/store/programStore'
import { useSettingsStore } from '@/store/settingsStore'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  fetchAiBlockComparison,
  fetchBlockAnalysis,
  fetchBlockProgramEvaluation,
  fetchProgramBlocks,
  blockAnalysisExportUrl,
  lifetimeExportUrl,
  updateBlockStartMaxes,
  type AiBlockComparisonResult,
  type BlockAnalysisBundle,
  type BlockComparisonResult,
  type DataQualityFlag,
  type LifetimeReferenceMetric,
  type ProgramEvaluationReport,
  type ProgramBlockIndexEntry,
} from '@/api/analytics'
import { toDisplayUnit, formatDisplayWeight } from '@/utils/units'
import { BlockWeeklySurface } from '@/components/analysis/BlockWeeklySurface'
import type { Program } from '@powerlifting/types'

type WeightUnit = 'kg' | 'lb'

function flagColor(flag: DataQualityFlag): string {
  if (flag.severity === 'critical') return 'red'
  if (flag.severity === 'warning') return 'yellow'
  return 'gray'
}

function cacheBadge(block: ProgramBlockIndexEntry) {
  if (block.stored) {
    return <Badge color="green" variant="light" size="sm" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Saved</Badge>
  }
  return <Badge color="gray" variant="light" size="sm" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Not run</Badge>
}

function kg(value: number | null | undefined, unit: WeightUnit): string {
  return typeof value === 'number' ? `${formatDisplayWeight(value, unit)} ${unit}` : '--'
}

function percent(value: number | null | undefined, multiplier = 1): string {
  return typeof value === 'number' ? `${(value * multiplier).toFixed(1)}%` : '--'
}

function metric(value: number | null | undefined, digits = 1): string {
  return typeof value === 'number' ? value.toFixed(digits) : '--'
}

function sortedPastBlocks(blocks: ProgramBlockIndexEntry[]): ProgramBlockIndexEntry[] {
  return blocks
    .filter((block) => !block.isCurrent)
    .sort((a, b) => b.endDate.localeCompare(a.endDate))
}

function QualityBadges({ flags }: { flags: DataQualityFlag[] }) {
  if (!flags.length) {
    return <Badge color="green" variant="light" size="sm" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Complete</Badge>
  }
  return (
    <Group gap={6} wrap="wrap">
      {flags.map((flag) => (
        <Badge key={flag.code} color={flagColor(flag)} variant="light" size="sm" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>{flag.label}</Badge>
      ))}
    </Group>
  )
}

function compactText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return [
      record.block,
      record.lift,
      record.finding,
      record.change,
      record.experiment,
      record.reason,
      record.why,
      record.evidence,
      record.tradeoff,
      record.risk,
      record.success_metric,
      record.confidence ? `Confidence: ${record.confidence}` : null,
    ].filter(Boolean).join(' - ')
  }
  return String(value ?? '')
}

function TextList({ items, empty = 'No findings yet.' }: { items: unknown[] | undefined; empty?: string }) {
  if (!items?.length) return <Text fz="sm" c="dimmed">{empty}</Text>
  return (
    <Stack gap={6}>
      {items.map((item, index) => (
        <Text key={index} fz="sm">{compactText(item)}</Text>
      ))}
    </Stack>
  )
}

function ProgramEvaluationSection({
  report,
  loading,
  error,
  onRefresh,
  readOnly = false,
  viewAthlete,
  publicView = false,
}: {
  report: ProgramEvaluationReport | null
  loading: boolean
  error: string | null
  onRefresh: () => void
  readOnly?: boolean
  viewAthlete?: string
  publicView?: boolean
}) {
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Group gap="xs">
          <Brain size={18} />
          <Text fw={500}>Program Analysis</Text>
          {report?.cached && <Badge color="green" variant="light" size="sm">Saved</Badge>}
          {report?.cache_miss && <Badge color="gray" variant="light" size="sm">Not generated</Badge>}
          {report?.insufficient_data && <Badge color="yellow" variant="light" size="sm">Limited data</Badge>}
        </Group>
        {!viewAthlete && (
          <Button size="xs" variant="subtle" leftSection={<RefreshCw size={14} />} loading={loading} onClick={onRefresh} disabled={readOnly}>
            {report?.cache_miss ? 'Generate' : 'Refresh'}
          </Button>
        )}
      </Group>
      {error && <Text c="red" fz="sm">{error}</Text>}
      {loading && !report ? (
        <Center mih={80}><Loader size="sm" /></Center>
      ) : report && publicView ? (
        <Stack gap="md">
          <Text size="sm" c="dimmed" p="sm" fs="italic" style={{ background: 'var(--mantine-color-default-hover)', borderRadius: 'var(--mantine-radius-sm)' }}>{report.summary || report.insufficient_data_reason || 'No program analysis summary returned.'}</Text>
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            {([['Working', report.what_is_working, 'green', '✓'], ['Not Working', report.what_is_not_working, 'red', '✗']] as const).map(([label, items, color, symbol]) => (
              <Stack gap="xs" key={label}>
                <Text size="sm" fw={500} c={color}>{label}</Text>
                {items?.length ? items.map((item, index) => (
                  <Group key={index} gap="xs" align="flex-start" wrap="nowrap">
                    <Badge variant="light" color={color} size="sm">{symbol}</Badge>
                    <Text size="xs">{compactText(item)}</Text>
                  </Group>
                )) : <Text fz="sm" c="dimmed">No findings yet.</Text>}
              </Stack>
            ))}
          </SimpleGrid>
          <Stack gap="xs">
            <Text size="sm" fw={500}>Key Takeaways</Text>
            <TextList items={report.key_takeaways} empty="No standout takeaways." />
          </Stack>
          {report.conclusion && <Text size="sm" fw={500} pt="sm" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>{report.conclusion}</Text>}
        </Stack>
      ) : report ? (
        <Stack gap="sm">
          <Text fz="sm">{report.summary || report.insufficient_data_reason || 'No program analysis summary returned.'}</Text>
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            <Stack gap={4}>
              <Text fw={500} fz="sm">Working</Text>
              <TextList items={report.what_is_working} />
            </Stack>
            <Stack gap={4}>
              <Text fw={500} fz="sm">Not Working</Text>
              <TextList items={report.what_is_not_working} />
            </Stack>
          </SimpleGrid>
          <Stack gap={4}>
            <Text fw={500} fz="sm">Key Takeaways</Text>
            <TextList items={report.key_takeaways} empty="No standout takeaways." />
          </Stack>
          {report.conclusion && <Text fz="sm" c="dimmed">{report.conclusion}</Text>}
        </Stack>
      ) : (
        <Text fz="sm" c="dimmed">Program analysis has not been generated for this block.</Text>
      )}
    </Paper>
  )
}

function BlockAnalysisDetails({
  bundle,
  unit,
  program,
  sex,
  onBundleUpdated,
  readOnly = false,
  viewAthlete,
  publicView = false,
}: {
  bundle: BlockAnalysisBundle
  unit: WeightUnit
  program: Program | null
  sex: 'male' | 'female'
  onBundleUpdated: (bundle: BlockAnalysisBundle) => void
  readOnly?: boolean
  viewAthlete?: string
  publicView?: boolean
}) {
  const outcome = bundle.historical.competitionOutcome
  const summary = bundle.historical.analyticsSummary
  const [startMaxes, setStartMaxes] = useState({
    squat_kg: bundle.historical.manualStartMaxes?.squat_kg ?? bundle.historical.startStrength.squat,
    bench_kg: bundle.historical.manualStartMaxes?.bench_kg ?? bundle.historical.startStrength.bench,
    deadlift_kg: bundle.historical.manualStartMaxes?.deadlift_kg ?? bundle.historical.startStrength.deadlift,
  })
  const [savingStartMaxes, setSavingStartMaxes] = useState(false)
  const [startMaxError, setStartMaxError] = useState<string | null>(null)
  const [programEvaluation, setProgramEvaluation] = useState<ProgramEvaluationReport | null>(null)
  const [programEvaluationLoading, setProgramEvaluationLoading] = useState(false)
  const [programEvaluationError, setProgramEvaluationError] = useState<string | null>(null)

  useEffect(() => {
    setStartMaxes({
      squat_kg: bundle.historical.manualStartMaxes?.squat_kg ?? bundle.historical.startStrength.squat,
      bench_kg: bundle.historical.manualStartMaxes?.bench_kg ?? bundle.historical.startStrength.bench,
      deadlift_kg: bundle.historical.manualStartMaxes?.deadlift_kg ?? bundle.historical.startStrength.deadlift,
    })
    setStartMaxError(null)
  }, [
    bundle.block.blockKey,
    bundle.historical.manualStartMaxes,
    bundle.historical.startStrength.squat,
    bundle.historical.startStrength.bench,
    bundle.historical.startStrength.deadlift,
  ])

  const loadProgramEvaluation = (refresh = false, cacheOnly = false) => {
    setProgramEvaluationLoading(true)
    setProgramEvaluationError(null)
    fetchBlockProgramEvaluation(bundle.block.blockKey, refresh, cacheOnly, viewAthlete)
      .then(setProgramEvaluation)
      .catch((err) => setProgramEvaluationError(err.message))
      .finally(() => setProgramEvaluationLoading(false))
  }

  useEffect(() => {
    setProgramEvaluation(null)
    loadProgramEvaluation(false, true)
  }, [bundle.block.blockKey])

  const saveStartMaxes = async () => {
    if (readOnly) return
    setSavingStartMaxes(true)
    setStartMaxError(null)
    try {
      await updateBlockStartMaxes(bundle.block.blockKey, startMaxes)
      const refreshed = await fetchBlockAnalysis(bundle.block.blockKey, true)
      onBundleUpdated(refreshed)
    } catch (err) {
      setStartMaxError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingStartMaxes(false)
    }
  }

  return (
    <Stack gap="md">
      {!viewAthlete && <Group justify="flex-end" wrap="wrap">
        <Button
          component="a"
          href={blockAnalysisExportUrl(bundle.block.blockKey, 'xlsx')}
          download
          size="sm"
          leftSection={<Download size={16} />}
        >
          Export Excel
        </Button>
        <Button
          component="a"
          href={blockAnalysisExportUrl(bundle.block.blockKey, 'markdown')}
          download
          size="sm"
          variant="light"
          leftSection={<Download size={16} />}
        >
          Export Markdown
        </Button>
        <Button
          component="a"
          href={blockAnalysisExportUrl(bundle.block.blockKey, 'pdf')}
          download
          size="sm"
          variant="light"
          leftSection={<Download size={16} />}
        >
          Export PDF
        </Button>
      </Group>}
      <SimpleGrid cols={{ base: 1, sm: 2, xl: 4 }}>
        <Paper withBorder p="md">
          <Group gap="xs" mb="xs">
            <History size={18} />
            <Text fw={500}>Block Window</Text>
          </Group>
          <Text fz="xl" fw={700}>{bundle.block.weekCount} weeks</Text>
          <Text fz="sm" c="dimmed">{bundle.block.startDate} to {bundle.block.endDate}</Text>
          <Text fz="xs" c="dimmed">{bundle.block.completedSessions}/{bundle.block.totalSessions} sessions completed</Text>
        </Paper>

        <Paper withBorder p="md">
          <Group gap="xs" mb="xs">
            <CheckCircle size={18} />
            <Text fw={500}>Compliance</Text>
          </Group>
          <Text fz="xl" fw={700}>{percent(summary.compliancePct)}</Text>
          <Text fz="sm" c="dimmed">{summary.sessionsAnalyzed} sessions analyzed</Text>
        </Paper>

        <Paper withBorder p="md">
          <Group gap="xs" mb="xs">
            <BarChart3 size={18} />
            <Text fw={500}>Load</Text>
          </Group>
          <Text fz="xl" fw={700}>{summary.totalVolumeKg.toLocaleString()} kg</Text>
          <Text fz="sm" c="dimmed">Total completed volume</Text>
        </Paper>

        <Paper withBorder p="md">
          <Group gap="xs" mb="xs">
            <AlertTriangle size={18} />
            <Text fw={500}>Fatigue</Text>
          </Group>
          <Text fz="xl" fw={700}>{percent(summary.fatigueIndex, 100)}</Text>
          <Text fz="sm" c="dimmed">Current state at block end</Text>
        </Paper>
      </SimpleGrid>

      <Paper withBorder p="md">
        <Group justify="space-between" mb="sm" align="flex-start">
          <Stack gap={2}>
            <Group gap="xs">
              <Save size={18} />
              <Text fw={500}>Block Start Maxes</Text>
              <Badge color={bundle.historical.startMaxesSource === 'manual' ? 'blue' : 'gray'} variant="light" size="sm">
                {bundle.historical.startMaxesSource === 'manual' ? 'Manual' : 'Estimated'}
              </Badge>
            </Group>
            <Text fz="xs" c="dimmed">Set the athlete's maxes at the beginning of this block so deltas are not inferred from early sessions.</Text>
          </Stack>
          {!viewAthlete && (
            <Button size="xs" leftSection={<Save size={14} />} loading={savingStartMaxes} onClick={saveStartMaxes} disabled={readOnly}>
              Save
            </Button>
          )}
        </Group>
        {startMaxError && <Text c="red" fz="sm" mb="sm">{startMaxError}</Text>}
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          {([
            ['squat_kg', 'Squat'],
            ['bench_kg', 'Bench'],
            ['deadlift_kg', 'Deadlift'],
          ] as const).map(([key, label]) => (
            <TextInput
              key={key}
              type="number"
              label={label}
              value={startMaxes[key] ?? ''}
              rightSection={<Text size="xs" c="dimmed" pr="xs">kg</Text>}
              rightSectionWidth={40}
              step={0.5}
              disabled={readOnly}
              onChange={(e) => {
                const value = e.currentTarget.value
                setStartMaxes((current) => ({
                  ...current,
                  [key]: value !== '' && !isNaN(Number(value)) ? Number(value) : null,
                }))
              }}
            />
          ))}
        </SimpleGrid>
      </Paper>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Paper withBorder p="md">
          <Group gap="xs" mb="sm">
            <BarChart3 size={18} />
            <Text fw={500}>Strength Start / End</Text>
          </Group>
          <Table fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Lift</Table.Th>
                <Table.Th ta="right">Start</Table.Th>
                <Table.Th ta="right">End</Table.Th>
                <Table.Th ta="right">Delta</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {(['squat', 'bench', 'deadlift', 'total'] as const).map((lift) => (
                <Table.Tr key={lift}>
                  <Table.Td tt="capitalize">{lift === 'total' ? 'Total' : lift}</Table.Td>
                  <Table.Td ta="right">{kg(bundle.historical.startStrength[lift], unit)}</Table.Td>
                  <Table.Td ta="right">{kg(bundle.historical.endStrength[lift], unit)}</Table.Td>
                  <Table.Td ta="right">{kg(bundle.historical.strengthDelta[lift], unit)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>

        {!bundle.block.trainingOnly && (
        <Paper withBorder p="md">
          <Group gap="xs" mb="sm">
            <Trophy size={18} />
            <Text fw={500}>Competition Outcome</Text>
          </Group>
          {outcome ? (
            <Stack gap="sm">
              <Group justify="space-between">
                <Stack gap={0}>
                  <Text fw={500}>{outcome.competitionName}</Text>
                  <Text fz="sm" c="dimmed">{outcome.competitionDate}</Text>
                </Stack>
                <Stack gap={0} ta="right">
                  <Text fw={700}>{kg(outcome.results?.total_kg, unit)}</Text>
                  <Text fz="xs" c="dimmed">Actual total</Text>
                </Stack>
              </Group>
              <SimpleGrid cols={3}>
                <Stack gap={0}>
                  <Text fz="xs" c="dimmed">DOTS</Text>
                  <Text fw={700}>{metric(outcome.dots, 2)}</Text>
                </Stack>
                <Stack gap={0}>
                  <Text fz="xs" c="dimmed">IPF GL</Text>
                  <Text fw={700}>{metric(outcome.ipfGl, 2)}</Text>
                </Stack>
                <Stack gap={0}>
                  <Text fz="xs" c="dimmed">Bodyweight</Text>
                  <Text fw={700}>{kg(outcome.bodyweightKg, unit)}</Text>
                </Stack>
              </SimpleGrid>
              {outcome.projectionAccuracy && (
                <Table fz="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Projection</Table.Th>
                      <Table.Th ta="right">Actual</Table.Th>
                      <Table.Th ta="right">Projected</Table.Th>
                      <Table.Th ta="right">Delta</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {(['squat_kg', 'bench_kg', 'deadlift_kg', 'total_kg'] as const).map((key) => {
                      const item = outcome.projectionAccuracy?.[key]
                      if (!item) return null
                      const label = key.replace('_kg', '')
                      return (
                        <Table.Tr key={key}>
                          <Table.Td tt="capitalize">{label === 'total' ? 'Total' : label}</Table.Td>
                          <Table.Td ta="right">{kg(item.actualKg, unit)}</Table.Td>
                          <Table.Td ta="right">{kg(item.projectedKg, unit)}</Table.Td>
                          <Table.Td ta="right">{kg(item.deltaKg, unit)}</Table.Td>
                        </Table.Tr>
                      )
                    })}
                  </Table.Tbody>
                </Table>
              )}
            </Stack>
          ) : (
            <Text fz="sm" c="dimmed">Competition results have not been recorded yet.</Text>
          )}
        </Paper>
        )}
      </SimpleGrid>

      {bundle.historical.missingData.length > 0 && (
      <Paper withBorder p="md">
        <Group gap="xs" mb="sm">
          <Database size={18} />
          <Text fw={500}>Data Quality</Text>
        </Group>
        <QualityBadges flags={bundle.historical.missingData} />
      </Paper>
      )}

      <ProgramEvaluationSection
        report={programEvaluation}
        loading={programEvaluationLoading}
        error={programEvaluationError}
        onRefresh={() => loadProgramEvaluation(true)}
        readOnly={readOnly}
        viewAthlete={viewAthlete}
        publicView={publicView}
      />

      <BlockWeeklySurface
        program={program}
        bundle={bundle}
        unit={unit}
        sex={sex}
        readOnlyAthlete={viewAthlete}
        publicView={publicView}
      />
    </Stack>
  )
}

export function PastBlocksPanel({ unit, readOnly = false, viewAthlete, viewProgram, viewSex, publicView = false }: { unit: WeightUnit; readOnly?: boolean; viewAthlete?: string; viewProgram?: Program | null; viewSex?: 'male' | 'female' | null; publicView?: boolean }) {
  const { program: ownProgram } = useProgramStore()
  const { sex: ownSex } = useSettingsStore()
  const program = viewAthlete ? viewProgram ?? null : ownProgram
  const sex = viewAthlete ? viewSex ?? ownSex : ownSex
  const [blocks, setBlocks] = useState<ProgramBlockIndexEntry[]>([])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [bundle, setBundle] = useState<BlockAnalysisBundle | null>(null)
  const [loadingBlocks, setLoadingBlocks] = useState(false)
  const [loadingAnalysis, setLoadingAnalysis] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pastBlocks = useMemo(() => sortedPastBlocks(blocks), [blocks])

  useEffect(() => {
    setLoadingBlocks(true)
    setError(null)
    fetchProgramBlocks(viewAthlete)
      .then((result) => {
        setBlocks(result)
        const first = sortedPastBlocks(result)[0]
        if (first) setSelectedKey((current) => current ?? first.blockKey)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingBlocks(false))
  }, [viewAthlete])

  const loadAnalysis = (blockKey: string, refresh = false) => {
    setSelectedKey(blockKey)
    setLoadingAnalysis(true)
    setError(null)
    fetchBlockAnalysis(blockKey, refresh, viewAthlete)
      .then(setBundle)
      .catch((err) => setError(err.message))
      .finally(() => setLoadingAnalysis(false))
  }

  if (loadingBlocks) {
    return <Center mih="20vh"><Loader /></Center>
  }

  if (!pastBlocks.length) {
    return (
      <Paper withBorder p="lg">
        <Text fw={500}>No past blocks found</Text>
        <Text fz="sm" c="dimmed">Past blocks are discovered from non-current values in session.block on the current program.</Text>
      </Paper>
    )
  }

  const renderBlockActions = (block: ProgramBlockIndexEntry) => (
    <Group gap={6} justify="flex-end" wrap="nowrap">
      <Button size="xs" variant="light" leftSection={<Eye size={14} />} onClick={() => loadAnalysis(block.blockKey, false)}>
        View
      </Button>
      {!viewAthlete && (
        <Menu withinPortal position="bottom-end" shadow="md" width={190}>
          <Menu.Target>
            <ActionIcon size="md" variant="subtle" color="gray" aria-label={`More actions for ${block.label}`} data-testid={`block-actions-${block.blockKey}`}>
              <MoreHorizontal size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<RefreshCw size={14} />} onClick={() => loadAnalysis(block.blockKey, true)} disabled={readOnly}>
              Refresh
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item component="a" href={blockAnalysisExportUrl(block.blockKey, 'xlsx')} download leftSection={<Download size={14} />}>
              Excel
            </Menu.Item>
            <Menu.Item component="a" href={blockAnalysisExportUrl(block.blockKey, 'markdown')} download leftSection={<Download size={14} />}>
              Markdown
            </Menu.Item>
            <Menu.Item component="a" href={blockAnalysisExportUrl(block.blockKey, 'pdf')} download leftSection={<Download size={14} />}>
              PDF
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
    </Group>
  )

  const renderBlockCard = (block: ProgramBlockIndexEntry) => (
    <Paper key={block.blockKey} withBorder p="sm" data-testid={`past-block-card-${block.blockKey}`}>
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text fw={500} lineClamp={1}>{block.label}</Text>
          <Text fz="xs" c="dimmed">{block.startDate} to {block.endDate} · W{block.weekStart}-{block.weekEnd}</Text>
        </Stack>
        <Badge variant="light" style={{ flexShrink: 0 }}>{block.completedSessions}/{block.totalSessions}</Badge>
      </Group>
      <Group justify="space-between" align="center" mt="xs" wrap="wrap" gap="xs">
        <Group gap={4} wrap="wrap">
          {block.linkedCompetition
            ? <Badge color="blue" variant="light" size="sm">{block.linkedCompetition.name}</Badge>
            : <Badge color="gray" variant="light" size="sm" style={{ whiteSpace: 'nowrap' }}>Training only</Badge>}
          {cacheBadge(block)}
        </Group>
        {renderBlockActions(block)}
      </Group>
    </Paper>
  )

  return (
    <Stack gap="md">
      {error && (
        <Paper withBorder p="md" style={{ borderColor: 'var(--mantine-color-red-4)' }}>
          <Text c="red">{error}</Text>
        </Paper>
      )}

      <Paper withBorder p="md">
        <Group justify="space-between" mb="sm">
          <Group gap="xs">
            <History size={18} />
            <Title order={3} fz="lg">Past Blocks</Title>
          </Group>
          <Badge variant="light">{pastBlocks.length} blocks</Badge>
        </Group>
        <Box visibleFrom="md" style={{ overflowX: 'auto' }}>
          <Table fz="sm" style={{ tableLayout: 'auto' }}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th style={{ whiteSpace: 'nowrap' }}>Block</Table.Th>
                <Table.Th style={{ whiteSpace: 'nowrap' }}>Date Range</Table.Th>
                <Table.Th visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>Sessions</Table.Th>
                <Table.Th visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>Competition</Table.Th>
                <Table.Th visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>Quality</Table.Th>
                <Table.Th visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>Report</Table.Th>
                <Table.Th ta="right" style={{ whiteSpace: 'nowrap' }}>Actions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {pastBlocks.map((block) => (
                <Table.Tr key={block.blockKey} bg={selectedKey === block.blockKey ? 'var(--mantine-color-default-hover)' : undefined}>
                  <Table.Td>
                    <Text fw={500}>{block.label}</Text>
                    <Text fz="xs" c="dimmed">W{block.weekStart}-{block.weekEnd}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text fz="sm">{block.startDate}</Text>
                    <Text fz="xs" c="dimmed">to {block.endDate}</Text>
                  </Table.Td>
                  <Table.Td visibleFrom="sm">{block.completedSessions}/{block.totalSessions}</Table.Td>
                  <Table.Td visibleFrom="sm">
                    {block.linkedCompetition ? (
                      <Stack gap={0}>
                        <Text fz="sm">{block.linkedCompetition.name}</Text>
                        <Text fz="xs" c="dimmed">{block.linkedCompetition.date}</Text>
                      </Stack>
                    ) : (
                      <Badge color="gray" variant="light" size="sm" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Training only</Badge>
                    )}
                  </Table.Td>
                  <Table.Td visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}><QualityBadges flags={block.dataQualityFlags} /></Table.Td>
                  <Table.Td visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>{cacheBadge(block)}</Table.Td>
                  <Table.Td ta="right">{renderBlockActions(block)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Box>
        <Stack hiddenFrom="md" gap="xs">
          {pastBlocks.map((block) => renderBlockCard(block))}
        </Stack>
      </Paper>

      {loadingAnalysis && <Center mih="12vh"><Loader size="sm" /></Center>}
      {bundle && !loadingAnalysis && (
        <BlockAnalysisDetails
          bundle={bundle}
          unit={unit}
          program={program}
            sex={sex}
          onBundleUpdated={setBundle}
          readOnly={readOnly}
          viewAthlete={viewAthlete}
          publicView={publicView}
        />
      )}
    </Stack>
  )
}

const TREND_COLORS = ['#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#dc2626']

function trendBlockLines(comparison: BlockComparisonResult) {
  const labels = new Map<string, string>()
  for (const point of comparison.trendSeries ?? []) {
    labels.set(point.blockKey, point.label)
  }
  return [...labels.entries()].map(([blockKey, label], index) => ({
    blockKey,
    label,
    color: TREND_COLORS[index % TREND_COLORS.length],
  }))
}

function trendChartData(
  comparison: BlockComparisonResult,
  metricKey: 'e1rmTotalKg' | 'estimatedDots' | 'volumeKg' | 'trainingDays',
  unit: WeightUnit,
) {
  const weeks = new Map<number, Record<string, number | string | null>>()
  for (const point of comparison.trendSeries ?? []) {
    const row = weeks.get(point.weekNumber) ?? { week: `W${point.weekNumber}`, weekNumber: point.weekNumber }
    const value = point[metricKey]
    row[point.blockKey] = typeof value === 'number'
      ? (metricKey === 'e1rmTotalKg' || metricKey === 'volumeKg' ? Number(formatDisplayWeight(value, unit)) : value)
      : null
    weeks.set(point.weekNumber, row)
  }
  return [...weeks.values()].sort((a, b) => Number(a.weekNumber) - Number(b.weekNumber))
}

function AiReportSection({ comparison }: { comparison: AiBlockComparisonResult }) {
  const report = comparison.report
  const sections: Array<[string, unknown[] | undefined]> = [
    ['Similarities', report.similarities],
    ['Differences', report.differences],
    ['What Worked', report.what_works],
    ['What Did Not Work', report.what_does_not_work],
    ['Lift Specific', report.lift_specific_insights],
    ['Exercise ROI', report.multi_block_exercise_roi],
    ['Cross-Block Correlations', report.cross_block_correlations],
    ['Pattern Detection', report.pattern_detections],
    ['Volume Dose Response', report.volume_dose_response],
    ['Bodyweight Relationship', report.bodyweight_relationships],
    ['Training Days', report.training_day_frequency],
    ['Best Value Blocks', report.best_value_blocks],
    ['Projection Accuracy', report.projection_accuracy],
    ['Progress Dropoffs', report.progress_dropoff_points],
    ['Fatigue Patterns', report.fatigue_patterns],
    ['Data Limits', report.data_limits],
  ]

  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Group gap="xs">
          <Brain size={18} />
          <Text fw={500}>AI Lifetime Analysis</Text>
          {comparison.cached && <Badge color="green" variant="light" size="sm">Saved</Badge>}
          {report.insufficient_data && <Badge color="yellow" variant="light" size="sm">Limited data</Badge>}
        </Group>
        <Text fz="xs" c="dimmed">{comparison.selectedBlockKeys.length} blocks</Text>
      </Group>
      <Stack gap="md">
        <Text fz="sm">{report.overall_summary || report.insufficient_data_reason || 'No AI summary returned.'}</Text>
        <SimpleGrid cols={{ base: 1, lg: 2 }}>
          {sections.map(([title, items]) => (
            <Paper key={title} withBorder p="sm">
              <Text fw={500} fz="sm">{title}</Text>
              <TextList items={items} />
            </Paper>
          ))}
        </SimpleGrid>
      </Stack>
    </Paper>
  )
}

function confidenceColor(confidence: string): string {
  if (confidence === 'high') return 'green'
  if (confidence === 'medium') return 'blue'
  return 'yellow'
}

function directionColor(direction: string): string {
  if (direction === 'positive') return 'green'
  if (direction === 'negative') return 'red'
  return 'gray'
}

function ConsolidatedRoiSection({ comparison, unit }: { comparison: BlockComparisonResult; unit: WeightUnit }) {
  const exerciseRoi = comparison.exerciseRoi ?? []
  const patterns = comparison.patternSignals ?? []
  const findings = comparison.correlationFindings ?? []

  return (
    <Stack gap="md">
      <Paper withBorder p="md">
        <Group justify="space-between" mb="sm" align="flex-start">
          <Stack gap={2}>
            <Group gap="xs">
              <GitCompare size={18} />
              <Text fw={500}>Exercise ROI Source Detail</Text>
            </Group>
            <Text fz="xs" c="dimmed">
              Exercise volume and correlation details from the selected source analyses. Current block is scoped to completed block-to-date data.
            </Text>
          </Stack>
          <Badge variant="light">{comparison.rows.length} source blocks</Badge>
        </Group>

        {comparison.rows.length < 2 ? (
          <Text fz="sm" c="dimmed">At least two source block analyses are needed for lifetime exercise ROI.</Text>
        ) : exerciseRoi.length ? (
          <Box style={{ overflowX: 'auto' }}>
            <Table fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Exercise</Table.Th>
                  <Table.Th ta="right">Blocks</Table.Th>
                  <Table.Th ta="right">Sets</Table.Th>
                  <Table.Th ta="right">Volume</Table.Th>
                  <Table.Th>Signals</Table.Th>
                  <Table.Th>Pattern</Table.Th>
                  <Table.Th>Confidence</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {exerciseRoi.map((row) => (
                  <Table.Tr key={row.exercise}>
                    <Table.Td>
                      <Text fw={500}>{row.exercise}</Text>
                      <Text fz="xs" c="dimmed">
                        {row.blocks.map((block) => `${block.label}: ${block.sets} sets`).join(' · ')}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">{row.blockCount}</Table.Td>
                    <Table.Td ta="right">{row.totalSets}</Table.Td>
                    <Table.Td ta="right">{kg(row.totalVolumeKg, unit)}</Table.Td>
                    <Table.Td>
                      <Group gap={4}>
                        <Badge color="green" variant="light" size="xs">+{row.positiveSignals}</Badge>
                        <Badge color="red" variant="light" size="xs">-{row.negativeSignals}</Badge>
                        <Badge color="gray" variant="light" size="xs">?{row.unclearSignals}</Badge>
                      </Group>
                      {row.correlatedLifts.length > 0 && (
                        <Text fz="xs" c="dimmed">{row.correlatedLifts.join(', ')}</Text>
                      )}
                    </Table.Td>
                    <Table.Td maw={420}>
                      <Text fz="sm">{row.summary}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge color={confidenceColor(row.confidence)} variant="light" size="sm">{row.confidence}</Badge>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>
        ) : (
          <Text fz="sm" c="dimmed">No repeated exercise ROI signals were found in the selected source blocks.</Text>
        )}
      </Paper>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Paper withBorder p="md">
          <Group gap="xs" mb="sm">
            <Brain size={18} />
            <Text fw={500}>Pattern Detection</Text>
          </Group>
          <Stack gap="sm">
            {patterns.length ? patterns.map((pattern, index) => (
              <Stack key={`${pattern.kind}-${index}`} gap={2}>
                <Group gap={6}>
                  <Badge color="gray" variant="light" size="xs">{pattern.kind.replace('_', ' ')}</Badge>
                  <Badge color={confidenceColor(pattern.confidence)} variant="light" size="xs">{pattern.confidence}</Badge>
                </Group>
                <Text fz="sm" fw={500}>{pattern.finding}</Text>
                <Text fz="xs" c="dimmed">{pattern.evidence}</Text>
              </Stack>
            )) : (
              <Text fz="sm" c="dimmed">No multi-block patterns detected yet.</Text>
            )}
          </Stack>
        </Paper>

        <Paper withBorder p="md">
          <Group gap="xs" mb="sm">
            <Database size={18} />
            <Text fw={500}>Correlation Findings</Text>
          </Group>
          <Stack gap="xs">
            {findings.length ? findings.slice(0, 12).map((finding, index) => (
              <Stack key={`${finding.blockKey}-${finding.exercise}-${finding.lift}-${index}`} gap={2}>
                <Group gap={6}>
                  <Badge color="gray" variant="light" size="xs">{finding.label}</Badge>
                  <Badge color={directionColor(finding.direction)} variant="light" size="xs">{finding.direction}</Badge>
                  <Badge color="blue" variant="light" size="xs">{finding.strength}</Badge>
                </Group>
                <Text fz="sm">
                  <Text span fw={500}>{finding.exercise}</Text> → {finding.lift}
                </Text>
                <Text fz="xs" c="dimmed">{finding.reasoning || finding.caveat}</Text>
              </Stack>
            )) : (
              <Text fz="sm" c="dimmed">No block correlation reports were found for the selected blocks.</Text>
            )}
          </Stack>
        </Paper>
      </SimpleGrid>
    </Stack>
  )
}

const POSITION_LABELS: Record<LifetimeReferenceMetric['position'], { label: string; color: string }> = {
  below_range: { label: 'Below range', color: 'orange' },
  within_range: { label: 'Within range', color: 'green' },
  above_range: { label: 'Above range', color: 'blue' },
}

function CurrentVsHistorySection({ comparison }: { comparison: BlockComparisonResult }) {
  const reference = comparison.lifetime?.current_vs_history
  if (!reference) return null
  const metrics = [...reference.metrics].sort((a, b) => {
    const rank = (item: LifetimeReferenceMetric) => (item.position === 'within_range' ? 1 : 0)
    return rank(a) - rank(b) || a.metric.localeCompare(b.metric)
  })
  const outside = metrics.filter((item) => item.position !== 'within_range').length
  return (
    <Paper withBorder p="md">
      <Group gap="xs" mb="xs">
        <GitCompare size={18} />
        <Text fw={500}>{reference.label} against {reference.reference_block_keys.length} past block{reference.reference_block_keys.length === 1 ? '' : 's'}</Text>
      </Group>
      <Text fz="xs" c="dimmed" mb="sm">
        Each current-block metric next to the min, median and max across the selected past blocks. {outside} of {metrics.length} metrics sit outside the historical range.
      </Text>
      <Box style={{ overflow: 'auto', maxHeight: 420 }}>
        <Table fz="sm" stickyHeader>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Metric</Table.Th>
              <Table.Th ta="right">Current</Table.Th>
              <Table.Th ta="right">Min</Table.Th>
              <Table.Th ta="right">Median</Table.Th>
              <Table.Th ta="right">Max</Table.Th>
              <Table.Th ta="right">Blocks</Table.Th>
              <Table.Th>Position</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {metrics.map((item) => {
              const position = POSITION_LABELS[item.position]
              return (
                <Table.Tr key={`${item.kind}-${item.metric}`}>
                  <Table.Td>{item.metric.replace(/[._]/g, ' ')}</Table.Td>
                  <Table.Td ta="right">{metric(item.current, 2)}</Table.Td>
                  <Table.Td ta="right">{metric(item.min, 2)}</Table.Td>
                  <Table.Td ta="right">{metric(item.median, 2)}</Table.Td>
                  <Table.Td ta="right">{metric(item.max, 2)}</Table.Td>
                  <Table.Td ta="right">{item.n}</Table.Td>
                  <Table.Td><Badge color={position.color} variant="light" size="sm">{position.label}</Badge></Table.Td>
                </Table.Tr>
              )
            })}
          </Table.Tbody>
        </Table>
      </Box>
    </Paper>
  )
}

export function LifetimeComparePanel({ unit, readOnly = false, viewAthlete }: { unit: WeightUnit; readOnly?: boolean; viewAthlete?: string }) {
  const [blocks, setBlocks] = useState<ProgramBlockIndexEntry[]>([])
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [comparison, setComparison] = useState<AiBlockComparisonResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [storingKey, setStoringKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const currentBlock = useMemo(() => blocks.find((block) => block.isCurrent) ?? null, [blocks])
  const pastBlocks = useMemo(() => sortedPastBlocks(blocks), [blocks])
  const sourceComparison = comparison?.deterministic ?? null
  const hasSourceBlocks = selectedKeys.length > 0
  const isMissingAiResult = comparison?.report?.cache_miss === true

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchProgramBlocks(viewAthlete)
      .then((result) => {
        if (cancelled) return null
        const defaultKeys = result
          .filter((block) => !block.isCurrent && block.stored)
          .map((block) => block.blockKey)
        setBlocks(result)
        setSelectedKeys(defaultKeys)
        if (!defaultKeys.length) return null
        return fetchAiBlockComparison({
          blockKeys: defaultKeys,
          cacheOnly: true,
          viewAthlete,
        })
      })
      .then((result) => {
        if (!cancelled && result) setComparison(result)
      })
      .catch((err) => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [viewAthlete])

  const runComparison = () => {
    if (readOnly) return
    setLoading(true)
    setError(null)
    fetchAiBlockComparison({
      blockKeys: selectedKeys,
      refresh: true,
      cacheOnly: false,
    })
      .then(setComparison)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }

  const analyseAndStore = (blockKey: string) => {
    if (readOnly) return
    setStoringKey(blockKey)
    setError(null)
    fetchBlockAnalysis(blockKey)
      .then(() => fetchProgramBlocks())
      .then((result) => {
        setBlocks(result)
        setSelectedKeys((current) => Array.from(new Set([...current, blockKey])))
        setComparison(null)
      })
      .catch((err) => setError(err.message))
      .finally(() => setStoringKey(null))
  }

  const setAllPastBlocks = () => {
    setSelectedKeys(blocks.filter((block) => !block.isCurrent && block.stored).map((block) => block.blockKey))
    setComparison(null)
  }

  const trendLines = sourceComparison ? trendBlockLines(sourceComparison) : []
  const e1rmTrendData = sourceComparison ? trendChartData(sourceComparison, 'e1rmTotalKg', unit) : []
  const dotsTrendData = sourceComparison ? trendChartData(sourceComparison, 'estimatedDots', unit) : []
  const volumeTrendData = sourceComparison ? trendChartData(sourceComparison, 'volumeKg', unit) : []
  const trainingDaysTrendData = sourceComparison ? trendChartData(sourceComparison, 'trainingDays', unit) : []

  return (
    <Stack gap="md">
      {error && (
        <Paper withBorder p="md" style={{ borderColor: 'var(--mantine-color-red-4)' }}>
          <Text c="red">{error}</Text>
        </Paper>
      )}

      <Paper withBorder p="md">
        <Group justify="space-between" align="flex-start" mb="md">
          <Group gap="xs">
            <GitCompare size={18} />
            <Title order={3} fz="lg">Lifetime Compare</Title>
          </Group>
          {!viewAthlete && (
            <Group gap="xs" wrap="wrap">
              <Button size="xs" variant="light" onClick={setAllPastBlocks} disabled={readOnly}>All stored past blocks</Button>
              {comparison && !isMissingAiResult && (
                <>
                  <Button component="a" href={lifetimeExportUrl('xlsx')} download size="xs" variant="light" leftSection={<Download size={14} />}>
                    Export Excel
                  </Button>
                  <Button component="a" href={lifetimeExportUrl('markdown')} download size="xs" variant="light" leftSection={<Download size={14} />}>
                    Export Markdown
                  </Button>
                  <Button component="a" href={lifetimeExportUrl('pdf')} download size="xs" variant="light" leftSection={<Download size={14} />}>
                    Export PDF
                  </Button>
                </>
              )}
              <Button size="xs" leftSection={<Brain size={14} />} onClick={runComparison} disabled={!hasSourceBlocks || loading || readOnly}>
                {comparison && !isMissingAiResult ? 'Regenerate AI Analysis' : 'Run AI Lifetime Analysis'}
              </Button>
            </Group>
          )}
        </Group>

        <Group gap="lg" align="flex-start">
          <Stack gap="xs" style={{ minWidth: 260 }}>
            {currentBlock ? (
              <Checkbox
                checked
                disabled
                label={`Current block-to-date (${currentBlock.label})`}
              />
            ) : (
              <Badge color="yellow" variant="light">No current block found</Badge>
            )}
            <Text fz="xs" c="dimmed">The current block is evaluated against the selected past blocks. It is never stored.</Text>
          </Stack>
          <Stack gap="xs" style={{ flex: 1 }}>
            {pastBlocks.length ? pastBlocks.map((block) => (
              <Group key={block.blockKey} gap="sm">
                <Checkbox
                  checked={selectedKeys.includes(block.blockKey)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked
                    setSelectedKeys((current) =>
                      checked
                        ? Array.from(new Set([...current, block.blockKey]))
                        : current.filter((key) => key !== block.blockKey),
                    )
                    setComparison(null)
                  }}
                  label={`${block.label}${block.linkedCompetition ? ` (${block.linkedCompetition.date})` : ' (training only)'}`}
                  disabled={readOnly || !!viewAthlete || !block.stored}
                />
                {block.stored ? (
                  <Badge color="green" variant="light" size="sm">Stored</Badge>
                ) : viewAthlete ? null : (
                  <Button
                    size="compact-xs"
                    variant="light"
                    onClick={() => analyseAndStore(block.blockKey)}
                    loading={storingKey === block.blockKey}
                    disabled={readOnly || storingKey !== null}
                  >
                    Analyse &amp; store
                  </Button>
                )}
              </Group>
            )) : (
              <Text fz="sm" c="dimmed">No past blocks are available yet.</Text>
            )}
          </Stack>
        </Group>
      </Paper>

      {loading && <Center mih="12vh"><Loader size="sm" /></Center>}

      {comparison && !loading && (
        <>
          {!sourceComparison || sourceComparison.rows.length === 0 ? (
            <Paper withBorder p="lg">
              <Text fw={500}>No source analyses selected</Text>
              <Text fz="sm" c="dimmed">Select at least one stored past block to compare the current block against.</Text>
            </Paper>
          ) : (
            <Stack gap="md">
              {isMissingAiResult ? viewAthlete ? null : (
                <Paper withBorder p="lg">
                  <Group gap="xs" mb="xs">
                    <AlertTriangle size={18} />
                    <Text fw={500}>No saved AI lifetime analysis for this source set</Text>
                  </Group>
                  <Text fz="sm" c="dimmed">
                    Run the AI lifetime analysis to compare the selected block analyses. Opening this page does not generate a new report.
                  </Text>
                </Paper>
              ) : (
                <AiReportSection comparison={comparison} />
              )}

              <CurrentVsHistorySection comparison={sourceComparison} />

              <SimpleGrid cols={{ base: 1, lg: 2 }}>
                <Paper withBorder p="md">
                  <Group gap="xs" mb="sm">
                    <BarChart3 size={18} />
                    <Text fw={500}>Estimated Total e1RM Trend</Text>
                  </Group>
                  <Box style={{ height: 320 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={e1rmTrendData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mantine-color-default-border)" />
                        <XAxis dataKey="week" tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <YAxis tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: 'var(--mantine-color-body)',
                            border: '1px solid var(--mantine-color-default-border)',
                          }}
                        />
                        <Legend />
                        {trendLines.map((line) => (
                          <Line key={line.blockKey} type="monotone" dataKey={line.blockKey} name={line.label} stroke={line.color} strokeWidth={2} connectNulls={false} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </Box>
                </Paper>

                <Paper withBorder p="md">
                  <Group gap="xs" mb="sm">
                    <Trophy size={18} />
                    <Text fw={500}>Estimated DOTS Trend</Text>
                  </Group>
                  <Box style={{ height: 320 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={dotsTrendData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mantine-color-default-border)" />
                        <XAxis dataKey="week" tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <YAxis tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: 'var(--mantine-color-body)',
                            border: '1px solid var(--mantine-color-default-border)',
                          }}
                        />
                        <Legend />
                        {trendLines.map((line) => (
                          <Line key={line.blockKey} type="monotone" dataKey={line.blockKey} name={line.label} stroke={line.color} strokeWidth={2} connectNulls={false} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </Box>
                </Paper>

                <Paper withBorder p="md">
                  <Group gap="xs" mb="sm">
                    <BarChart3 size={18} />
                    <Text fw={500}>Weekly Volume Trend</Text>
                  </Group>
                  <Box style={{ height: 320 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={volumeTrendData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mantine-color-default-border)" />
                        <XAxis dataKey="week" tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <YAxis tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <RechartsTooltip contentStyle={{ backgroundColor: 'var(--mantine-color-body)', border: '1px solid var(--mantine-color-default-border)' }} />
                        <Legend />
                        {trendLines.map((line) => (
                          <Line key={line.blockKey} type="monotone" dataKey={line.blockKey} name={line.label} stroke={line.color} strokeWidth={2} connectNulls={false} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </Box>
                </Paper>

                <Paper withBorder p="md">
                  <Group gap="xs" mb="sm">
                    <CheckCircle size={18} />
                    <Text fw={500}>Training Days per Week</Text>
                  </Group>
                  <Box style={{ height: 320 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trainingDaysTrendData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mantine-color-default-border)" />
                        <XAxis dataKey="week" tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <YAxis allowDecimals={false} tick={{ fill: 'var(--mantine-color-dimmed)' }} />
                        <RechartsTooltip contentStyle={{ backgroundColor: 'var(--mantine-color-body)', border: '1px solid var(--mantine-color-default-border)' }} />
                        <Legend />
                        {trendLines.map((line) => (
                          <Line key={line.blockKey} type="monotone" dataKey={line.blockKey} name={line.label} stroke={line.color} strokeWidth={2} connectNulls={false} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </Box>
                </Paper>
              </SimpleGrid>

              <Paper withBorder p="md">
                <Group gap="xs" mb="sm">
                  <GitCompare size={18} />
                  <Text fw={500}>Block Comparison</Text>
                </Group>
                <Box style={{ overflowX: 'auto' }}>
                  <Table fz="sm">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Block</Table.Th>
                        <Table.Th>Competitions / Goals</Table.Th>
                        <Table.Th ta="right">Actual Total</Table.Th>
                        <Table.Th ta="right">DOTS</Table.Th>
                        <Table.Th ta="right">e1RM Delta</Table.Th>
                        <Table.Th ta="right">Compliance</Table.Th>
                        <Table.Th ta="right">Fatigue</Table.Th>
                        <Table.Th ta="right">Projection Delta</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {sourceComparison.rows.map((row) => (
                        <Table.Tr key={row.blockKey}>
                          <Table.Td>
                            <Text fw={500}>{row.label}</Text>
                            <Text fz="xs" c="dimmed">{row.startDate} to {row.endDate}</Text>
                          </Table.Td>
                          <Table.Td>
                            {(row.competitions?.length || row.goals?.length) ? (
                              <Stack gap={4}>
                                {row.competitions?.map((competition) => (
                                  <Stack key={`${competition.name}-${competition.date}`} gap={0}>
                                    <Group gap={4}>
                                      <Text fz="sm">{competition.name}</Text>
                                      <Badge color={competition.status === 'completed' ? 'green' : 'blue'} variant="light" size="xs">{competition.status}</Badge>
                                    </Group>
                                    <Text fz="xs" c="dimmed">
                                      {competition.date}
                                      {typeof competition.targetTotalKg === 'number' && ` · target ${kg(competition.targetTotalKg, unit)}`}
                                      {typeof competition.resultTotalKg === 'number' && ` · result ${kg(competition.resultTotalKg, unit)}`}
                                    </Text>
                                  </Stack>
                                ))}
                                {row.goals?.map((goal) => (
                                  <Text key={goal.id} fz="xs" c="dimmed">
                                    Goal: {goal.title}
                                    {typeof goal.targetTotalKg === 'number' && ` · ${kg(goal.targetTotalKg, unit)}`}
                                    {typeof goal.targetDots === 'number' && ` · ${goal.targetDots.toFixed(1)} DOTS`}
                                  </Text>
                                ))}
                              </Stack>
                            ) : (
                              <Badge color="gray" variant="light" size="sm">No comp/goal context</Badge>
                            )}
                          </Table.Td>
                          <Table.Td ta="right">{kg(row.actualTotalKg, unit)}</Table.Td>
                          <Table.Td ta="right">
                            {row.actualDots != null ? metric(row.actualDots, 2) : row.estimatedDots != null ? `${metric(row.estimatedDots, 2)} est.` : '--'}
                          </Table.Td>
                          <Table.Td ta="right">{kg(row.e1rmDeltaKg, unit)}</Table.Td>
                          <Table.Td ta="right">{percent(row.compliancePct)}</Table.Td>
                          <Table.Td ta="right">{percent(row.fatigueIndex, 100)}</Table.Td>
                          <Table.Td ta="right">{kg(row.projectionTotalDeltaKg, unit)}</Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </Box>
              </Paper>

              <SimpleGrid cols={{ base: 1, lg: 2 }}>
                <Paper withBorder p="md">
                  <Group gap="xs" mb="sm">
                    <BarChart3 size={18} />
                    <Text fw={500}>Volume Dose Response by Lift</Text>
                  </Group>
                  <Box style={{ overflowX: 'auto' }}>
                    <Table fz="sm">
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>Block</Table.Th>
                          <Table.Th>Lift</Table.Th>
                          <Table.Th ta="right">Avg INOL</Table.Th>
                          <Table.Th ta="right">Sets</Table.Th>
                          <Table.Th ta="right">Volume</Table.Th>
                          <Table.Th ta="right">Delta</Table.Th>
                          <Table.Th ta="right">kg / 1k volume</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {(sourceComparison.liftDoseResponse ?? []).map((row) => (
                          <Table.Tr key={`${row.blockKey}-${row.lift}`}>
                            <Table.Td>{row.label}</Table.Td>
                            <Table.Td tt="capitalize">{row.lift}</Table.Td>
                            <Table.Td ta="right">{metric(row.avgInol, 2)}</Table.Td>
                            <Table.Td ta="right">{row.sets}</Table.Td>
                            <Table.Td ta="right">{kg(row.volumeKg, unit)}</Table.Td>
                            <Table.Td ta="right">{kg(row.strengthDeltaKg, unit)}</Table.Td>
                            <Table.Td ta="right">{metric(row.responsePer1000Kg, 3)}</Table.Td>
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  </Box>
                </Paper>

                <Paper withBorder p="md">
                  <Group gap="xs" mb="sm">
                    <Database size={18} />
                    <Text fw={500}>Training Days vs Progress</Text>
                  </Group>
                  <Box style={{ overflowX: 'auto' }}>
                    <Table fz="sm">
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>Block</Table.Th>
                          <Table.Th ta="right">Weeks</Table.Th>
                          <Table.Th ta="right">Training Days</Table.Th>
                          <Table.Th ta="right">Avg Days/Wk</Table.Th>
                          <Table.Th ta="right">Total Delta</Table.Th>
                          <Table.Th ta="right">Compliance</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {(sourceComparison.trainingDayResponse ?? []).map((row) => (
                          <Table.Tr key={row.blockKey}>
                            <Table.Td>{row.label}</Table.Td>
                            <Table.Td ta="right">{row.completedWeeks}</Table.Td>
                            <Table.Td ta="right">{row.totalTrainingDays}</Table.Td>
                            <Table.Td ta="right">{metric(row.avgTrainingDaysPerWeek, 2)}</Table.Td>
                            <Table.Td ta="right">{kg(row.strengthDeltaKg, unit)}</Table.Td>
                            <Table.Td ta="right">{percent(row.compliancePct)}</Table.Td>
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  </Box>
                </Paper>
              </SimpleGrid>

              <ConsolidatedRoiSection comparison={sourceComparison} unit={unit} />
            </Stack>
          )}
        </>
      )}
    </Stack>
  )
}
