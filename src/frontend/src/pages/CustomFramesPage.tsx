import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, Button, Center, Group, Loader, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { ArrowLeft, Code2, Database } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import {
  fetchBacktestJob,
  fetchMetricVersions,
  fetchSavedMetrics,
  fetchTemplatesAndSchema,
  previewCustomFrame,
  saveMetricVersion,
  startSparkBacktest,
  type BacktestJobRecord,
  type CustomFrameTemplate,
  type FrameExecutionResult,
  type MetricDefinitionRecord,
  type MetricSummary,
  type ParameterSpec,
  type SemanticSchemaDoc,
} from '@/api/customFrames'
import { TemplateGallery } from '@/components/custom-frames/TemplateGallery'
import { SemanticSchemaDrawer } from '@/components/custom-frames/SemanticSchemaDrawer'
import { FrameEditorPanel } from '@/components/custom-frames/FrameEditorPanel'
import { PreviewChartPanel } from '@/components/custom-frames/PreviewChartPanel'
import { BacktestReportCardPanel } from '@/components/custom-frames/BacktestReportCardPanel'
import { VersionHistoryPanel } from '@/components/custom-frames/VersionHistoryPanel'

function defaultsMap(specs: ParameterSpec[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const spec of specs) {
    out[spec.name] = spec.default
  }
  return out
}

function extractApiError(err: unknown): string {
  const axiosErr = err as { response?: { data?: { error?: string | { message?: string } } }; message?: string }
  const payload = axiosErr.response?.data?.error
  if (typeof payload === 'string') return payload
  if (payload && typeof payload === 'object' && typeof payload.message === 'string') return payload.message
  return axiosErr.message || 'Unexpected error'
}

export default function CustomFramesPage() {
  const { permissions } = useAuth()
  const canWrite = permissions.includes('analytics:write')

  const [loading, setLoading] = useState(true)
  const [schemaOpen, setSchemaOpen] = useState(false)
  const [templates, setTemplates] = useState<CustomFrameTemplate[]>([])
  const [schema, setSchema] = useState<SemanticSchemaDoc | null>(null)
  const [savedMetrics, setSavedMetrics] = useState<MetricSummary[]>([])

  const [metricId, setMetricId] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [forkedFrom, setForkedFrom] = useState<string | null>(null)
  const [sourceCode, setSourceCode] = useState('')
  const [parameters, setParameters] = useState<ParameterSpec[]>([])
  const [paramValues, setParamValues] = useState<Record<string, number>>({})
  const [includeSensitivity, setIncludeSensitivity] = useState(true)

  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const [activeVersion, setActiveVersion] = useState<number | null>(null)
  const [versions, setVersions] = useState<MetricDefinitionRecord[]>([])

  const [previewResult, setPreviewResult] = useState<FrameExecutionResult | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const [backtestJob, setBacktestJob] = useState<BacktestJobRecord | null>(null)
  const [startingBacktest, setStartingBacktest] = useState(false)
  const [pollingBacktest, setPollingBacktest] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const applyTemplate = useCallback((tpl: CustomFrameTemplate) => {
    setMetricId(`custom_${tpl.id}`)
    setName(`${tpl.name} (Fork)`)
    setDescription(tpl.description)
    setForkedFrom(tpl.id)
    setSourceCode(tpl.source_code)
    setParameters(tpl.parameters)
    setParamValues(defaultsMap(tpl.parameters))
    setActiveSavedId(null)
    setActiveVersion(null)
    setVersions([])
    setBacktestJob(null)
    setErrorMessage(null)
  }, [])

  const loadVersionsFor = useCallback(async (id: string) => {
    try {
      const list = await fetchMetricVersions(id)
      setVersions(list)
    } catch {
      setVersions([])
    }
  }, [])

  useEffect(() => {
    let active = true
    async function init() {
      setLoading(true)
      try {
        const [{ templates: tplList, schema: schemaDoc }, saved] = await Promise.all([
          fetchTemplatesAndSchema(),
          fetchSavedMetrics().catch(() => []),
        ])
        if (!active) return
        setTemplates(tplList)
        setSchema(schemaDoc)
        setSavedMetrics(saved)
        if (saved.length > 0) {
          const first = saved[0]
          setMetricId(first.metric_id)
          setName(first.name)
          setDescription(first.description)
          setForkedFrom(first.forked_from)
          setSourceCode(first.source_code)
          setParameters(first.parameters)
          setParamValues(defaultsMap(first.parameters))
          setActiveSavedId(first.metric_id)
          setActiveVersion(first.latest_version)
          void loadVersionsFor(first.metric_id)
        } else if (tplList.length > 0) {
          applyTemplate(tplList[0])
        }
      } catch (err) {
        if (active) setErrorMessage(extractApiError(err))
      } finally {
        if (active) setLoading(false)
      }
    }
    void init()
    return () => { active = false }
  }, [applyTemplate, loadVersionsFor])

  const pollJobOnce = useCallback(async (jobId: string) => {
    setPollingBacktest(true)
    try {
      const updated = await fetchBacktestJob(jobId)
      setBacktestJob(updated)
    } catch (err) {
      setErrorMessage(extractApiError(err))
    } finally {
      setPollingBacktest(false)
    }
  }, [])

  useEffect(() => {
    if (!backtestJob || !['queued', 'running'].includes(backtestJob.status)) return
    const timer = window.setInterval(() => {
      void pollJobOnce(backtestJob.job_id)
    }, 4000)
    return () => window.clearInterval(timer)
  }, [backtestJob, pollJobOnce])

  async function handleSelectSaved(metric: MetricSummary) {
    setMetricId(metric.metric_id)
    setName(metric.name)
    setDescription(metric.description)
    setForkedFrom(metric.forked_from)
    setSourceCode(metric.source_code)
    setParameters(metric.parameters)
    setParamValues(defaultsMap(metric.parameters))
    setActiveSavedId(metric.metric_id)
    setActiveVersion(metric.latest_version)
    setBacktestJob(null)
    setErrorMessage(null)
    await loadVersionsFor(metric.metric_id)
  }

  function handleLoadVersion(record: MetricDefinitionRecord) {
    setMetricId(record.metric_id)
    setName(record.name)
    setDescription(record.description)
    setForkedFrom(record.forked_from)
    setSourceCode(record.source_code)
    setParameters(record.parameters)
    setParamValues(defaultsMap(record.parameters))
    setActiveSavedId(record.metric_id)
    setActiveVersion(record.version)
  }

  async function handlePreview() {
    setPreviewLoading(true)
    setErrorMessage(null)
    try {
      const result = await previewCustomFrame({
        source_code: sourceCode,
        parameters,
        params: paramValues,
        include_sensitivity: includeSensitivity,
      })
      setPreviewResult(result)
    } catch (err) {
      setErrorMessage(extractApiError(err))
    } finally {
      setPreviewLoading(false)
    }
  }

  async function handleSaveVersion() {
    setSaving(true)
    setErrorMessage(null)
    try {
      const created = await saveMetricVersion({
        metric_id: metricId || undefined,
        name,
        description,
        forked_from: forkedFrom,
        engine: 'lambda_frame',
        parameters,
        source_code: sourceCode,
      })
      setActiveSavedId(created.metric_id)
      setActiveVersion(created.version)
      setMetricId(created.metric_id)
      notifications.show({
        title: 'Immutable version saved',
        message: `${created.name} saved as v${created.version} (${created.definition_hash.slice(0, 10)})`,
        color: 'teal',
      })
      const [updatedList, updatedVersions] = await Promise.all([
        fetchSavedMetrics(),
        fetchMetricVersions(created.metric_id),
      ])
      setSavedMetrics(updatedList)
      setVersions(updatedVersions)
    } catch (err) {
      setErrorMessage(extractApiError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleStartBacktest() {
    if (!activeSavedId) return
    setStartingBacktest(true)
    setErrorMessage(null)
    try {
      const job = await startSparkBacktest(activeSavedId, {
        version: activeVersion ?? undefined,
        params: paramValues,
        holdout_weeks: 20,
        prior_delta: 0.15,
      })
      setBacktestJob(job)
      notifications.show({
        title: 'Spark backtest queued',
        message: `Job ${job.job_id} submitted to EMR Serverless Flex`,
        color: 'orange',
      })
    } catch (err) {
      setErrorMessage(extractApiError(err))
    } finally {
      setStartingBacktest(false)
    }
  }

  if (loading) {
    return (
      <Center mih={320}>
        <Loader aria-label="Loading custom analytics workbook" />
      </Center>
    )
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Stack gap={2}>
          <Group gap="xs">
            <Code2 size={20} />
            <Title order={2}>Custom Analytics Frames</Title>
            <Badge variant="light" color="blue">Hybrid Lambda + Spark</Badge>
          </Group>
          <Text fz="sm" c="dimmed">
            Fork built-in powerlifting metrics, tune bounded parameters in isolated Lambda frames, and validate with rolling-origin Spark backtests.
          </Text>
        </Stack>
        <Group gap="xs">
          <Button
            component={Link}
            to="/analysis"
            variant="subtle"
            size="xs"
            leftSection={<ArrowLeft size={14} />}
          >
            Back to Analysis
          </Button>
          <Button
            variant="light"
            size="xs"
            leftSection={<Database size={14} />}
            onClick={() => setSchemaOpen(true)}
          >
            Semantic Layer v1 Schema
          </Button>
        </Group>
      </Group>

      {!canWrite && (
        <Alert color="blue" variant="light" title="Read-only view">
          <Text fz="xs">
            You have read-only analytics access. Saving new metric versions and launching Spark backtests require analytics write permission.
          </Text>
        </Alert>
      )}

      {errorMessage && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setErrorMessage(null)} title="Frame error">
          <Text fz="xs">{errorMessage}</Text>
        </Alert>
      )}

      <TemplateGallery
        templates={templates}
        savedMetrics={savedMetrics}
        activeMetricId={activeSavedId}
        onForkTemplate={applyTemplate}
        onSelectSaved={handleSelectSaved}
      />

      <FrameEditorPanel
        metricId={metricId}
        name={name}
        description={description}
        forkedFrom={forkedFrom}
        sourceCode={sourceCode}
        parameters={parameters}
        paramValues={paramValues}
        includeSensitivity={includeSensitivity}
        canWrite={canWrite}
        previewLoading={previewLoading}
        saving={saving}
        onMetricIdChange={setMetricId}
        onNameChange={setName}
        onDescriptionChange={setDescription}
        onSourceCodeChange={setSourceCode}
        onParametersChange={setParameters}
        onParamValueChange={(paramName, val) => setParamValues(prev => ({ ...prev, [paramName]: val }))}
        onIncludeSensitivityChange={setIncludeSensitivity}
        onPreview={handlePreview}
        onSaveVersion={handleSaveVersion}
      />

      <PreviewChartPanel result={previewResult} />

      <BacktestReportCardPanel
        savedMetricId={activeSavedId}
        savedVersion={activeVersion}
        job={backtestJob}
        canWrite={canWrite}
        starting={startingBacktest}
        polling={pollingBacktest}
        onStartBacktest={handleStartBacktest}
        onRefreshJob={() => backtestJob && void pollJobOnce(backtestJob.job_id)}
      />

      <VersionHistoryPanel
        versions={versions}
        activeVersion={activeVersion}
        onLoadVersion={handleLoadVersion}
      />

      <SemanticSchemaDrawer
        opened={schemaOpen}
        onClose={() => setSchemaOpen(false)}
        schema={schema}
      />
    </Stack>
  )
}
