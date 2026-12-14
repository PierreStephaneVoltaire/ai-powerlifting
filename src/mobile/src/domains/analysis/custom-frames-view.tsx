import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native'
import { Host, Slider } from '@expo/ui'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { NativeChart } from '@/ui/native-chart'
import { CollapsibleSection } from '@/ui/collapsible-section'
import { DASH, formatDateLabel, formatMetricValue, formatNumber, titleCase } from './format'
import { Badge, Body, Card, CardTitle, Chip, DataRow, LinkButton, Muted, Row } from './ui'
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
  type FrameSpec,
  type MetricDefinitionRecord,
  type MetricSummary,
  type ParameterSpec,
  type SemanticSchemaDoc,
} from './custom-frames-api'

const DEFAULT_SPEC: FrameSpec = {
  schema_version: 'v1',
  source: 'weekly_loads',
  group_by: 'week',
  lift_filter: 'all',
  kind: 'weighted_sum',
  base_offset: 0,
  terms: [
    { label: 'Fatigue Index', field: 'fi_score', agg: 'mean', weight: 1, scale: 1, offset: 0, normalize: 'none' },
  ],
  transform: { kind: 'none' },
  zones: [],
}

const BACKTEST_POLL_DELAY_MS = 4000
const ACTIVE_BACKTEST_STATUSES = new Set(['queued', 'running'])

function defaultsMap(specs: ParameterSpec[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const spec of specs) {
    out[spec.name] = spec.default
  }
  return out
}

function seriesLabel(point: { date?: string; x?: string; week?: string }, index: number): string {
  return point.x ?? point.date ?? point.week ?? String(index)
}

function zoneThresholds(
  zones: FrameSpec['zones'],
  paramValues: Record<string, number>,
  parameters: ParameterSpec[],
): { value: number; label: string }[] {
  const thresholds: { value: number; label: string }[] = []
  for (const zone of zones) {
    let value = typeof zone.max === 'number' ? zone.max : null
    if (value == null && zone.max_param) {
      if (zone.max_param in paramValues) {
        value = paramValues[zone.max_param]
      } else {
        const spec = parameters.find((parameter) => parameter.name === zone.max_param)
        if (spec) value = spec.default
      }
    }
    if (value != null && Number.isFinite(value)) thresholds.push({ value, label: zone.label })
  }
  return thresholds
}

export function CustomFramesView() {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { access, readOnly } = useEntry()
  const canWrite = !readOnly && Boolean(access?.permissions.includes('analytics:write'))

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [templates, setTemplates] = useState<CustomFrameTemplate[]>([])
  const [schema, setSchema] = useState<SemanticSchemaDoc | null>(null)
  const [schemaOpen, setSchemaOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [savedMetrics, setSavedMetrics] = useState<MetricSummary[]>([])

  const [metricId, setMetricId] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [forkedFrom, setForkedFrom] = useState<string | null>(null)
  const [spec, setSpec] = useState<FrameSpec>(DEFAULT_SPEC)
  const [parameters, setParameters] = useState<ParameterSpec[]>([])
  const [paramValues, setParamValues] = useState<Record<string, number>>({})

  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const [activeVersion, setActiveVersion] = useState<number | null>(null)
  const [versions, setVersions] = useState<MetricDefinitionRecord[]>([])

  const [previewResult, setPreviewResult] = useState<FrameExecutionResult | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const [backtestJob, setBacktestJob] = useState<BacktestJobRecord | null>(null)
  const [startingBacktest, setStartingBacktest] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  const applyTemplate = useCallback((template: CustomFrameTemplate) => {
    setMetricId('')
    setName(`${template.name} (Custom)`)
    setDescription(template.description)
    setForkedFrom(template.id)
    setSpec(structuredClone(template.spec))
    setParameters(structuredClone(template.parameters))
    setParamValues(defaultsMap(template.parameters))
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

  const selectSaved = useCallback(async (metric: MetricSummary) => {
    setMetricId(metric.metric_id)
    setName(metric.name)
    setDescription(metric.description)
    setForkedFrom(metric.forked_from)
    setSpec(structuredClone(metric.spec))
    setParameters(structuredClone(metric.parameters))
    setParamValues(defaultsMap(metric.parameters))
    setActiveSavedId(metric.metric_id)
    setActiveVersion(metric.latest_version)
    setBacktestJob(null)
    setErrorMessage(null)
    await loadVersionsFor(metric.metric_id)
  }, [loadVersionsFor])

  const loadVersion = useCallback((record: MetricDefinitionRecord) => {
    setMetricId(record.metric_id)
    setName(record.name)
    setDescription(record.description)
    setForkedFrom(record.forked_from)
    setSpec(structuredClone(record.spec))
    setParameters(structuredClone(record.parameters))
    setParamValues(defaultsMap(record.parameters))
    setActiveSavedId(record.metric_id)
    setActiveVersion(record.version)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      try {
        const [{ templates: templateList, schema: schemaDoc }, saved] = await Promise.all([
          fetchTemplatesAndSchema(),
          fetchSavedMetrics().catch(() => [] as MetricSummary[]),
        ])
        if (!active) return
        setTemplates(templateList)
        setSchema(schemaDoc)
        setSavedMetrics(saved)
        if (saved.length > 0) {
          const first = saved[0]
          setMetricId(first.metric_id)
          setName(first.name)
          setDescription(first.description)
          setForkedFrom(first.forked_from)
          setSpec(structuredClone(first.spec))
          setParameters(structuredClone(first.parameters))
          setParamValues(defaultsMap(first.parameters))
          setActiveSavedId(first.metric_id)
          setActiveVersion(first.latest_version)
          void loadVersionsFor(first.metric_id)
        } else if (templateList.length > 0) {
          applyTemplate(templateList[0])
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : String(error))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [applyTemplate, loadVersionsFor])

  useEffect(() => {
    if (!backtestJob || !ACTIVE_BACKTEST_STATUSES.has(backtestJob.status)) return
    const timer = setInterval(() => {
      void (async () => {
        try {
          const updated = await fetchBacktestJob(backtestJob.job_id)
          setBacktestJob(updated)
        } catch (error) {
          setErrorMessage(error instanceof Error ? error.message : String(error))
        }
      })()
    }, BACKTEST_POLL_DELAY_MS)
    pollTimer.current = timer
    return () => {
      clearInterval(timer)
      pollTimer.current = null
    }
  }, [backtestJob])

  const handlePreview = async () => {
    setPreviewLoading(true)
    setErrorMessage(null)
    try {
      const result = await previewCustomFrame({
        spec,
        parameters,
        params: paramValues,
        include_sensitivity: true,
      })
      setPreviewResult(result)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleSaveVersion = async () => {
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
        spec,
      })
      setActiveSavedId(created.metric_id)
      setActiveVersion(created.version)
      setMetricId(created.metric_id)
      const [updatedList, updatedVersions] = await Promise.all([
        fetchSavedMetrics(),
        fetchMetricVersions(created.metric_id),
      ])
      setSavedMetrics(updatedList)
      setVersions(updatedVersions)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const handleStartBacktest = async () => {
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
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setStartingBacktest(false)
    }
  }

  if (loading) {
    return (
      <View testID="custom-frames-loading" style={[styles.screen, styles.center, { backgroundColor: colors.bgBase }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    )
  }

  return (
    <ScrollView
      testID="custom-frames-view"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
    >

      {!canWrite ? (
        <Card testID="frames-readonly-card">
          <Body>{t('frames.readOnlyNotice')}</Body>
        </Card>
      ) : null}

      {loadError ? (
        <Card testID="frames-load-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{loadError}</Text>
        </Card>
      ) : null}

      {errorMessage ? (
        <Card testID="frames-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{errorMessage}</Text>
        </Card>
      ) : null}

      <Card testID="frames-gallery">
        <CardTitle>{t('frames.gallery')}</CardTitle>
        {savedMetrics.length === 0 ? (
          <Muted>{t('frames.noSavedMetrics')}</Muted>
        ) : (
          savedMetrics.map((metric) => (
            <PressableCard
              key={metric.metric_id}
              title={metric.name}
              subtitle={t('frames.versionSummary', {
                latest: String(metric.latest_version),
                count: String(metric.version_count),
              })}
              active={metric.metric_id === activeSavedId}
              testID={`frames-metric-${metric.metric_id}`}
              onPress={() => { void selectSaved(metric) }}
            />
          ))
        )}
        {templates.length > 0 ? (
          <CollapsibleSection label={t('frames.templates')} isOpen={templatesOpen} onOpenChange={setTemplatesOpen}>
            <View style={styles.templateList}>
              <Text style={[styles.templateTitle, { color: colors.textPrimary }]}>{t('frames.templates')}</Text>
              <Text style={[styles.templateSubtitle, { color: colors.textMuted }]}>{t('frames.templatesHint')}</Text>
              {templates.map((template) => (
                <View key={template.id} style={styles.templateItem}>
                  <Text style={[styles.templateTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {template.name}
                  </Text>
                  <Text style={[styles.templateSubtitle, { color: colors.textMuted }]} numberOfLines={2}>
                    {template.description}
                  </Text>
                  <LinkButton
                    label={t('frames.useTemplate')}
                    testID={`frames-template-${template.id}`}
                    onPress={() => applyTemplate(template)}
                  />
                </View>
              ))}
            </View>
          </CollapsibleSection>
        ) : null}
      </Card>

      <Card testID="frames-editor">
        <View style={styles.rowBetween}>
          <CardTitle>{t('frames.editor')}</CardTitle>
          {forkedFrom ? <Badge label={forkedFrom} /> : null}
        </View>
        <View style={styles.inputRow}>
          <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('frames.name')}</Text>
          <TextInput
            testID="frames-input-name"
            value={name}
            onChangeText={setName}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <View style={styles.inputRow}>
          <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('frames.description')}</Text>
          <TextInput
            testID="frames-input-description"
            value={description}
            onChangeText={setDescription}
            multiline
            style={[styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            placeholderTextColor={colors.textMuted}
          />
        </View>

        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('frames.terms')}</Text>
        {spec.terms.map((term, index) => (
          <View key={`${term.label}-${index}`} style={styles.termRow}>
            <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{term.label}</Text>
            <Muted style={tabularNums}>
              {term.field} · {term.agg} · {t('frames.weight', { value: formatNumber(term.weight, 2) })}
              {term.weight_param ? ` (${term.weight_param})` : ''} · {t('frames.scale', { value: formatNumber(term.scale, 2) })}
              {term.offset !== 0 ? ` + ${formatNumber(term.offset, 2)}` : ''}
              {term.normalize !== 'none' ? ` · ${term.normalize}` : ''}
            </Muted>
            {canWrite ? (
              <Row>
                <LinkButton
                  label={t('frames.removeTerm')}
                  testID={`frames-remove-term-${index}`}
                  onPress={() => setSpec((previous) => ({ ...previous, terms: previous.terms.filter((_, idx) => idx !== index) }))}
                />
              </Row>
            ) : null}
          </View>
        ))}
        {canWrite ? (
          <LinkButton
            label={t('frames.addTerm')}
            testID="frames-add-term"
            onPress={() => setSpec((previous) => ({
              ...previous,
              terms: [
                ...previous.terms,
                { label: 'New term', field: 'fi_score', agg: 'mean', weight: 1, scale: 1, offset: 0, normalize: 'none' },
              ],
            }))}
          />
        ) : null}

        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('frames.transform')}</Text>
        <Muted style={tabularNums}>
          {spec.transform.kind}
          {spec.transform.window != null ? ` · ${t('frames.window', { value: String(spec.transform.window) })}` : ''}
          {spec.transform.alpha != null ? ` · α ${formatNumber(spec.transform.alpha, 2)}` : ''}
        </Muted>

        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('frames.bounds')}</Text>
        {spec.zones.length === 0 ? (
          <Muted>{t('frames.noZones')}</Muted>
        ) : (
          spec.zones.map((zone, index) => (
            <Muted key={`${zone.label}-${index}`} style={tabularNums}>
              {zone.label}
              {zone.max != null ? ` ≤ ${formatNumber(zone.max, 2)}` : ''}
              {zone.max_param ? ` (${zone.max_param})` : ''}
            </Muted>
          ))
        )}

        {parameters.length > 0 ? (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('frames.parameters')}</Text>
            {parameters.map((parameter) => (
              <View key={parameter.name} style={styles.paramRow}>
                <View style={styles.paramHeader}>
                  <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{parameter.label}</Text>
                  <Muted style={tabularNums}>
                    {formatNumber(paramValues[parameter.name] ?? parameter.default, 2)} {parameter.unit}
                  </Muted>
                </View>
                <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} style={styles.paramSlider}>
                  <Slider
                    value={paramValues[parameter.name] ?? parameter.default}
                    min={parameter.min}
                    max={parameter.max}
                    step={parameter.step}
                    disabled={!canWrite}
                    onValueChange={(value) => setParamValues((previous) => ({
                      ...previous,
                      [parameter.name]: Math.min(parameter.max, Math.max(parameter.min, value)),
                    }))}
                    testID={`frames-param-slider-${parameter.name}`}
                  />
                </Host>
              </View>
            ))}
          </>
        ) : null}

        <Row>
          <LinkButton
            label={previewLoading ? t('common.loading') : t('frames.preview')}
            testID="frames-preview"
            disabled={previewLoading}
            onPress={() => { void handlePreview() }}
          />
          <LinkButton
            label={saving ? t('common.saving') : t('frames.saveVersion')}
            testID="frames-save-version"
            disabled={!canWrite || saving}
            onPress={() => { void handleSaveVersion() }}
          />
        </Row>
      </Card>

      {previewResult ? (
        <Card testID="frames-preview-card">
          <CardTitle>{t('frames.previewTitle')}</CardTitle>
          <Muted style={tabularNums}>
            {t('frames.previewMeta', {
              rows: String(previewResult.series.length),
              ms: String(previewResult.execution_ms),
            })}
          </Muted>
          {previewResult.series.length > 0 ? (
            <NativeChart
              type="line"
              data={previewResult.series
                .filter((point) => typeof point.value === 'number' && Number.isFinite(point.value))
                .map((point, index) => ({ x: seriesLabel(point, index), y: point.value }))}
              referenceLines={zoneThresholds(spec.zones, paramValues, parameters)
                .map((threshold) => ({ value: threshold.value, color: colors.fatigueMid, dashed: true, label: threshold.label }))}
              color={colors.accent}
              height={200}
              title={t('frames.previewChart')}
              testID="frames-preview-chart"
            />
          ) : null}
          {previewResult.sensitivity && previewResult.sensitivity.band.length > 0 ? (
            <NativeChart
              type="area"
              data={previewResult.sensitivity.band
                .filter((point) => Number.isFinite(point.lower) && Number.isFinite(point.upper))
                .map((point, index) => ({
                  x: seriesLabel(point, index),
                  y: (point.lower + point.upper) / 2,
                }))}
              color={colors.liftBench}
              height={160}
              title={t('frames.backtestSensitivityChart')}
              testID="frames-sensitivity-chart"
            />
          ) : null}
          <View style={styles.seriesList}>
            {previewResult.series.slice(-14).map((point, index) => (
              <View key={`${point.date ?? point.x ?? point.week ?? index}-${index}`} style={styles.seriesRow}>
                <Text style={[styles.bodyText, { color: colors.textSecondary }, tabularNums]}>
                  {point.date ?? point.x ?? point.week ?? ''}
                </Text>
                <Text style={[styles.bodyText, { color: colors.textPrimary }, tabularNums]}>
                  {formatMetricValue(point.value)}
                </Text>
                {point.zone ? <Badge label={point.zone} /> : null}
              </View>
            ))}
          </View>
          {previewResult.quick_correlation ? (
            <Muted style={tabularNums}>
              {t('frames.quickCorrelation', {
                rho: previewResult.quick_correlation.spearman_rho != null
                  ? formatNumber(previewResult.quick_correlation.spearman_rho, 2)
                  : DASH,
                hit: previewResult.quick_correlation.next_week_hit_rate != null
                  ? formatNumber(previewResult.quick_correlation.next_week_hit_rate * 100, 0)
                  : DASH,
                n: String(previewResult.quick_correlation.sample_size),
              })}
            </Muted>
          ) : null}
          {Object.entries(previewResult.summary).map(([key, value]) => (
            <DataRow
              key={key}
              label={titleCase(key)}
              value={typeof value === 'number' ? formatMetricValue(value) : value == null ? DASH : String(value)}
              valueStyle={tabularNums}
            />
          ))}
        </Card>
      ) : null}

      <Card testID="frames-backtest-card">
        <View style={styles.rowBetween}>
          <CardTitle>{t('frames.backtest')}</CardTitle>
          <LinkButton
            label={startingBacktest ? t('common.loading') : t('frames.startBacktest')}
            testID="frames-start-backtest"
            disabled={!activeSavedId || !canWrite || startingBacktest}
            onPress={() => { void handleStartBacktest() }}
          />
        </View>
        {!activeSavedId ? (
          <Muted>{t('frames.backtestNeedsSaved')}</Muted>
        ) : !backtestJob ? (
          <Muted>{t('frames.backtestNeverRun')}</Muted>
        ) : (
          <>
            <Row>
              <Badge
                label={backtestJob.status}
                tone={backtestJob.status === 'succeeded' ? undefined : backtestJob.status === 'failed' ? 'danger' : 'accent'}
              />
              <Muted style={tabularNums}>{t('frames.versionLabel', { version: String(backtestJob.version) })}</Muted>
            </Row>
            {backtestJob.error ? (
              <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{backtestJob.error}</Text>
            ) : null}
            {backtestJob.report_card ? (
              <>
                <View style={styles.rowBetween}>
                  <Badge label={t('frames.grade', { grade: backtestJob.report_card.verdict.grade })} tone="accent" />
                  <Muted style={tabularNums}>
                    {t('frames.verdictSummary', {
                      rho: backtestJob.report_card.verdict.holdout_spearman_rho != null
                        ? formatNumber(backtestJob.report_card.verdict.holdout_spearman_rho, 2)
                        : DASH,
                      hit: backtestJob.report_card.verdict.next_week_hit_rate != null
                        ? formatNumber(backtestJob.report_card.verdict.next_week_hit_rate * 100, 0)
                        : DASH,
                    })}
                  </Muted>
                </View>
                <Body>{backtestJob.report_card.verdict.summary}</Body>
                {Object.entries(backtestJob.report_card.outcomes).map(([outcome, result]) => (
                  <Muted key={outcome} style={tabularNums}>
                    {titleCase(outcome)} · {t('frames.outcomeSummary', {
                      rho: result.spearman_rho != null ? formatNumber(result.spearman_rho, 2) : DASH,
                      holdout: result.holdout_spearman_rho != null ? formatNumber(result.holdout_spearman_rho, 2) : DASH,
                      n: String(result.sample_size),
                    })}
                  </Muted>
                ))}
                <Muted style={tabularNums}>
                  {t('frames.holdoutSummary', {
                    weeks: String(backtestJob.report_card.holdout_split.holdout_weeks),
                    start: formatDateLabel(backtestJob.report_card.holdout_split.holdout_start),
                    end: formatDateLabel(backtestJob.report_card.holdout_split.holdout_end),
                  })}
                </Muted>
                <Muted style={tabularNums}>
                  {t('frames.stability', {
                    grade: backtestJob.report_card.prior_sensitivity.stability_grade,
                    spread: formatNumber(backtestJob.report_card.prior_sensitivity.rho_spread, 3),
                  })}
                </Muted>
              </>
            ) : ACTIVE_BACKTEST_STATUSES.has(backtestJob.status) ? (
              <Row>
                <ActivityIndicator color={colors.accent} size="small" />
                <Muted>{t('frames.backtestRunning')}</Muted>
              </Row>
            ) : null}
          </>
        )}
      </Card>

      <Card testID="frames-versions-card">
        <View style={styles.rowBetween}>
          <CardTitle>{t('frames.versions')}</CardTitle>
          {schema ? (
            <LinkButton
              label={t('frames.availableFields')}
              testID="frames-schema-toggle"
              onPress={() => setSchemaOpen((previous) => !previous)}
            />
          ) : null}
        </View>
        {versions.length === 0 ? (
          <Muted>{t('frames.noVersions')}</Muted>
        ) : (
          [...versions]
            .sort((a, b) => b.version - a.version)
            .map((record) => (
              <View key={record.version} style={styles.versionRow}>
                <View style={styles.versionHeader}>
                  <Text style={[styles.bodyText, { color: colors.textPrimary }]}>
                    {t('frames.versionLabel', { version: String(record.version) })}
                  </Text>
                  {record.version === activeVersion ? <Badge label={t('frames.activeVersion')} tone="accent" /> : null}
                  <Muted style={tabularNums}>{formatDateLabel(record.created_at)}</Muted>
                </View>
                <Muted style={tabularNums}>
                  {record.name} · {record.spec.kind} · {record.spec.terms.length} {t('frames.terms').toLowerCase()}
                </Muted>
                <Row>
                  <LinkButton
                    label={t('frames.loadVersion')}
                    testID={`frames-load-version-${record.version}`}
                    onPress={() => loadVersion(record)}
                  />
                </Row>
              </View>
            ))
        )}
        {schemaOpen && schema ? (
          <View testID="frames-schema-panel">
            {Object.entries(schema.tables).map(([table, columns]) => (
              <View key={table} style={styles.schemaTable}>
                <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{table}</Text>
                <Muted style={tabularNums}>
                  {columns.map((column) => `${column.name}: ${column.type}`).join(' · ')}
                </Muted>
              </View>
            ))}
          </View>
        ) : null}
      </Card>
    </ScrollView>
  )
}

function PressableCard({
  title,
  subtitle,
  active,
  testID,
  onPress,
}: {
  title: string
  subtitle: string
  active: boolean
  testID: string
  onPress: () => void
}) {
  return (
    <Chip
      label={`${title}${subtitle ? ` — ${subtitle}` : ''}`}
      active={active}
      testID={testID}
      onPress={onPress}
    />
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputLabel: {
    width: 96,
    fontSize: 13,
  },
  input: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
  },
  inputMultiline: {
    flex: 1,
    minHeight: 64,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 6,
  },
  termRow: {
    gap: 2,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  paramRow: {
    gap: 4,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  paramHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  paramSlider: {
    height: 40,
  },
  templateList: {
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  templateItem: {
    gap: 4,
  },
  templateTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  templateSubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  paramControls: {
    flexDirection: 'row',
    gap: 8,
  },
  seriesList: {
    gap: 2,
  },
  seriesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  versionRow: {
    gap: 4,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  versionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  schemaTable: {
    gap: 2,
    paddingVertical: 4,
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 18,
  },
})
