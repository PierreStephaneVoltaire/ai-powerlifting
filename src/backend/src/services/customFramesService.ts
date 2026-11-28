import { randomUUID } from 'node:crypto'
import { AppError } from '../middleware/errorHandler'
import {
  AwsLambdaFrameExecutor,
  DynamoCustomFramesStore,
  EmrServerlessBacktestExecutor,
  LocalPythonTestFrameExecutor,
  formatJobSortKey,
  formatMetricSortKey,
  type CustomFramesStore,
  type LambdaFrameExecutor,
  type SparkBacktestExecutor,
} from './customFrames/adapters'
import {
  BUILTIN_TEMPLATES,
  SCHEMA_VERSION,
  SEMANTIC_SCHEMA_V1,
  computeDefinitionHash,
  precheckFrameSource,
  resolveParamValues,
  validateParameterSpecs,
} from './customFrames/catalog'
import { fetchAuthorizedSemanticSlice, type OperationInvoker } from './customFrames/semanticSlice'
import type {
  BacktestJobRecord,
  CustomFrameEngine,
  CustomFrameTemplate,
  FrameExecutionResult,
  MetricDefinitionRecord,
  MetricSummary,
  SemanticSchemaDoc,
} from './customFrames/types'

const METRIC_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/
const ATHLETE_PK_RE = /^[A-Za-z0-9:_#-]{1,128}$/

export interface CustomFramesServiceDeps {
  store?: CustomFramesStore
  lambdaExecutor?: LambdaFrameExecutor
  sparkExecutor?: SparkBacktestExecutor
  invokeOperation?: OperationInvoker
}

export interface CreateMetricInput {
  metric_id?: string
  name: string
  description?: string
  forked_from?: string | null
  engine?: CustomFrameEngine
  parameters?: unknown
  source_code: string
}

export interface PreviewFrameInput {
  source_code: string
  parameters?: unknown
  params?: unknown
  include_sensitivity?: boolean
}

export interface RunMetricInput {
  version?: number
  params?: unknown
  include_sensitivity?: boolean
}

export interface StartBacktestInput {
  version?: number
  params?: unknown
  holdout_weeks?: number
  prior_delta?: number
}

function slugifyMetricId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  return slug.length >= 2 ? slug : `metric_${randomUUID().slice(0, 8)}`
}

function validateAthletePk(athletePk: string): string {
  if (!athletePk || !ATHLETE_PK_RE.test(athletePk)) {
    throw new AppError('Valid authenticated Athlete scope is required', 401, 'AUTH_REQUIRED')
  }
  return athletePk
}

function validateMetricId(metricId: string): string {
  const cleaned = metricId.trim().toLowerCase()
  if (!METRIC_ID_RE.test(cleaned)) {
    throw new AppError('metric_id must match [a-z0-9][a-z0-9_-]{1,63}', 400, 'INVALID_METRIC_ID')
  }
  return cleaned
}

function defaultLambdaExecutor(): LambdaFrameExecutor {
  if (process.env.CUSTOM_FRAMES_LOCAL_RUNNER === 'true') {
    return new LocalPythonTestFrameExecutor()
  }
  return new AwsLambdaFrameExecutor()
}

export class CustomFramesService {
  private readonly store: CustomFramesStore
  private readonly lambdaExecutor: LambdaFrameExecutor
  private readonly sparkExecutor: SparkBacktestExecutor
  private readonly invokeOperation?: OperationInvoker

  constructor(deps: CustomFramesServiceDeps = {}) {
    this.store = deps.store ?? new DynamoCustomFramesStore()
    this.lambdaExecutor = deps.lambdaExecutor ?? defaultLambdaExecutor()
    this.sparkExecutor = deps.sparkExecutor ?? new EmrServerlessBacktestExecutor()
    this.invokeOperation = deps.invokeOperation
  }

  getTemplatesAndSchema(): { templates: CustomFrameTemplate[]; schema: SemanticSchemaDoc } {
    return {
      templates: BUILTIN_TEMPLATES,
      schema: SEMANTIC_SCHEMA_V1,
    }
  }

  async listMetrics(athletePk: string): Promise<MetricSummary[]> {
    const pk = validateAthletePk(athletePk)
    const records = await this.store.listMetricRecords(pk)
    const grouped = new Map<string, MetricDefinitionRecord[]>()
    for (const rec of records) {
      const list = grouped.get(rec.metric_id) || []
      list.push(rec)
      grouped.set(rec.metric_id, list)
    }
    const summaries: MetricSummary[] = []
    for (const versions of grouped.values()) {
      versions.sort((a, b) => b.version - a.version)
      const latest = versions[0]
      summaries.push({
        metric_id: latest.metric_id,
        latest_version: latest.version,
        version_count: versions.length,
        name: latest.name,
        description: latest.description,
        forked_from: latest.forked_from,
        engine: latest.engine,
        definition_hash: latest.definition_hash,
        parameters: latest.parameters,
        source_code: latest.source_code,
        schema_version: latest.schema_version,
        created_at: latest.created_at,
      })
    }
    return summaries.sort((a, b) => b.created_at.localeCompare(a.created_at))
  }

  async listMetricVersions(athletePk: string, metricId: string): Promise<MetricDefinitionRecord[]> {
    const pk = validateAthletePk(athletePk)
    const id = validateMetricId(metricId)
    return this.store.listMetricVersions(pk, id)
  }

  async createMetricVersion(athletePk: string, input: CreateMetricInput): Promise<MetricDefinitionRecord> {
    const pk = validateAthletePk(athletePk)
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : ''
    if (!name) throw new AppError('Metric name is required', 400, 'INVALID_NAME')
    const description = typeof input.description === 'string' ? input.description.trim().slice(0, 400) : ''
    const metricId = validateMetricId(input.metric_id || slugifyMetricId(name))
    const engine: CustomFrameEngine = input.engine === 'spark_batch' ? 'spark_batch' : 'lambda_frame'
    const forkedFrom = typeof input.forked_from === 'string' && input.forked_from.trim()
      ? input.forked_from.trim().slice(0, 64)
      : null

    const parameters = validateParameterSpecs(input.parameters)
    precheckFrameSource(input.source_code)

    const existing = await this.store.listMetricVersions(pk, metricId)
    const nextVersion = existing.length ? Math.max(...existing.map(v => v.version)) + 1 : 1
    const definitionHash = computeDefinitionHash(input.source_code, parameters, SCHEMA_VERSION)
    const now = new Date().toISOString()

    const record: MetricDefinitionRecord = {
      pk,
      sk: formatMetricSortKey(metricId, nextVersion),
      metric_id: metricId,
      version: nextVersion,
      athlete_pk: pk,
      name,
      description,
      forked_from: forkedFrom,
      engine,
      parameters,
      source_code: input.source_code,
      definition_hash: definitionHash,
      schema_version: SCHEMA_VERSION,
      created_at: now,
    }
    await this.store.putMetricVersion(record)
    return record
  }

  async previewFrame(athletePk: string, input: PreviewFrameInput): Promise<FrameExecutionResult> {
    const pk = validateAthletePk(athletePk)
    precheckFrameSource(input.source_code)
    const parameters = validateParameterSpecs(input.parameters)
    const resolvedParams = resolveParamValues(parameters, input.params)
    const { slice, rpe_table } = await fetchAuthorizedSemanticSlice(pk, this.invokeOperation)
    return this.lambdaExecutor.execute({
      source_code: input.source_code,
      parameter_specs: parameters,
      params: resolvedParams,
      frames: slice,
      schema_version: SCHEMA_VERSION,
      include_sensitivity: input.include_sensitivity !== false,
      rpe_table,
    })
  }

  private async resolveMetricVersion(
    athletePk: string,
    metricId: string,
    requestedVersion?: number,
  ): Promise<MetricDefinitionRecord> {
    const id = validateMetricId(metricId)
    if (requestedVersion !== undefined) {
      const versionNum = Number(requestedVersion)
      if (!Number.isInteger(versionNum) || versionNum < 1) {
        throw new AppError('version must be a positive integer', 400, 'INVALID_VERSION')
      }
      const found = await this.store.getMetricVersion(athletePk, id, versionNum)
      if (!found) throw new AppError(`Metric ${id} v${versionNum} not found`, 404, 'METRIC_NOT_FOUND')
      return found
    }
    const versions = await this.store.listMetricVersions(athletePk, id)
    if (!versions.length) throw new AppError(`Metric ${id} not found`, 404, 'METRIC_NOT_FOUND')
    return versions[0]
  }

  async runMetric(athletePk: string, metricId: string, input: RunMetricInput = {}): Promise<FrameExecutionResult> {
    const pk = validateAthletePk(athletePk)
    const definition = await this.resolveMetricVersion(pk, metricId, input.version)
    const resolvedParams = resolveParamValues(definition.parameters, input.params)
    const { slice, rpe_table } = await fetchAuthorizedSemanticSlice(pk, this.invokeOperation)
    const result = await this.lambdaExecutor.execute({
      source_code: definition.source_code,
      parameter_specs: definition.parameters,
      params: resolvedParams,
      frames: slice,
      schema_version: definition.schema_version,
      include_sensitivity: input.include_sensitivity !== false,
      rpe_table,
    })
    return {
      ...result,
      metric_id: definition.metric_id,
      version: definition.version,
      definition_hash: definition.definition_hash,
    }
  }

  async startBacktest(athletePk: string, metricId: string, input: StartBacktestInput = {}): Promise<BacktestJobRecord> {
    const pk = validateAthletePk(athletePk)
    const definition = await this.resolveMetricVersion(pk, metricId, input.version)
    const resolvedParams = resolveParamValues(definition.parameters, input.params)
    const holdoutWeeks = input.holdout_weeks === undefined ? 20 : Math.min(Math.max(Math.round(Number(input.holdout_weeks)), 4), 52)
    const priorDelta = input.prior_delta === undefined ? 0.15 : Math.min(Math.max(Number(input.prior_delta), 0.05), 0.35)
    const { slice, rpe_table } = await fetchAuthorizedSemanticSlice(pk, this.invokeOperation)
    const jobId = `bt_${Date.now()}_${randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()

    const started = await this.sparkExecutor.start({
      athlete_pk: pk,
      job_id: jobId,
      definition,
      params: resolvedParams,
      frames: slice,
      rpe_table,
      holdout_weeks: holdoutWeeks,
      prior_delta: priorDelta,
    })

    const record: BacktestJobRecord = {
      pk,
      sk: formatJobSortKey(jobId),
      job_id: jobId,
      athlete_pk: pk,
      metric_id: definition.metric_id,
      version: definition.version,
      definition_hash: definition.definition_hash,
      rpe_table,
      status: started.status,
      emr_job_run_id: started.emr_job_run_id,
      input_s3_uri: started.input_s3_uri,
      output_s3_uri: started.output_s3_uri,
      created_at: now,
      updated_at: now,
      error: null,
      report_card: null,
    }
    await this.store.putBacktestJob(record)
    return record
  }

  async getBacktestJob(athletePk: string, jobId: string): Promise<BacktestJobRecord> {
    const pk = validateAthletePk(athletePk)
    if (!jobId || !/^[A-Za-z0-9_-]{3,128}$/.test(jobId)) {
      throw new AppError('Invalid jobId', 400, 'INVALID_JOB_ID')
    }
    const existing = await this.store.getBacktestJob(pk, jobId)
    if (!existing) throw new AppError('Backtest job not found', 404, 'JOB_NOT_FOUND')
    if (existing.status === 'succeeded' || existing.status === 'failed' || existing.status === 'cancelled') {
      return existing
    }
    const polled = await this.sparkExecutor.poll(existing)
    if (polled.status !== existing.status || polled.report_card || polled.error) {
      const updated: BacktestJobRecord = {
        ...existing,
        status: polled.status,
        error: polled.error,
        report_card: polled.report_card,
        updated_at: new Date().toISOString(),
      }
      await this.store.putBacktestJob(updated)
      return updated
    }
    return existing
  }
}

export const defaultCustomFramesService = new CustomFramesService()
