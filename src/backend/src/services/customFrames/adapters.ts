import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import {
  EMRServerlessClient,
  GetJobRunCommand,
  StartJobRunCommand,
} from '@aws-sdk/client-emr-serverless'
import { AppError } from '../../middleware/errorHandler'
import { computeDefinitionHash } from './catalog'
import type {
  BacktestJobRecord,
  BacktestJobStatus,
  BacktestReportCard,
  FrameExecutionResult,
  FrameSpec,
  MetricDefinitionRecord,
  ParameterSpec,
  SemanticSliceV1,
} from './types'

const DEFAULT_AWS_REGION = 'ca-central-1'

export interface CustomFramesStore {
  listMetricRecords(athletePk: string): Promise<MetricDefinitionRecord[]>
  listMetricVersions(athletePk: string, metricId: string): Promise<MetricDefinitionRecord[]>
  getMetricVersion(athletePk: string, metricId: string, version: number): Promise<MetricDefinitionRecord | null>
  putMetricVersion(record: MetricDefinitionRecord): Promise<void>
  putBacktestJob(record: BacktestJobRecord): Promise<void>
  getBacktestJob(athletePk: string, jobId: string): Promise<BacktestJobRecord | null>
}

export interface LambdaInvocationInput {
  spec: FrameSpec
  parameter_specs: ParameterSpec[]
  params: Record<string, number>
  frames: SemanticSliceV1
  schema_version: 'v1'
  include_sensitivity: boolean
  rpe_table: string
}

export interface LambdaFrameExecutor {
  execute(input: LambdaInvocationInput): Promise<FrameExecutionResult>
}

export interface SparkBacktestStartInput {
  athlete_pk: string
  job_id: string
  definition: MetricDefinitionRecord
  params: Record<string, number>
  frames: SemanticSliceV1
  rpe_table: string
  holdout_weeks: number
  prior_delta: number
}

export interface SparkBacktestExecutor {
  start(input: SparkBacktestStartInput): Promise<{
    emr_job_run_id: string
    input_s3_uri: string
    output_s3_uri: string
    status: BacktestJobStatus
  }>
  poll(job: BacktestJobRecord): Promise<{
    status: BacktestJobStatus
    error: string | null
    report_card: BacktestReportCard | null
  }>
}

export function formatMetricSortKey(metricId: string, version: number): string {
  return `METRIC#${metricId}#v${String(version).padStart(6, '0')}`
}

export function formatJobSortKey(jobId: string): string {
  return `JOB#${jobId}`
}

export class DynamoCustomFramesStore implements CustomFramesStore {
  private readonly doc: DynamoDBDocumentClient
  private readonly tableName: string

  constructor(tableName = process.env.CUSTOM_FRAMES_TABLE_NAME || 'if-powerlifting-custom-frames') {
    this.tableName = tableName
    this.doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || DEFAULT_AWS_REGION }))
  }

  async listMetricRecords(athletePk: string): Promise<MetricDefinitionRecord[]> {
    const out = await this.doc.send(new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
      ExpressionAttributeValues: { ':pk': athletePk, ':prefix': 'METRIC#' },
    }))
    return (out.Items || []) as MetricDefinitionRecord[]
  }

  async listMetricVersions(athletePk: string, metricId: string): Promise<MetricDefinitionRecord[]> {
    const out = await this.doc.send(new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
      ExpressionAttributeValues: { ':pk': athletePk, ':prefix': `METRIC#${metricId}#v` },
      ScanIndexForward: false,
    }))
    return (out.Items || []) as MetricDefinitionRecord[]
  }

  async getMetricVersion(athletePk: string, metricId: string, version: number): Promise<MetricDefinitionRecord | null> {
    const out = await this.doc.send(new GetCommand({
      TableName: this.tableName,
      Key: { pk: athletePk, sk: formatMetricSortKey(metricId, version) },
    }))
    return (out.Item as MetricDefinitionRecord | undefined) || null
  }

  async putMetricVersion(record: MetricDefinitionRecord): Promise<void> {
    await this.doc.send(new PutCommand({
      TableName: this.tableName,
      Item: record,
      ConditionExpression: 'attribute_not_exists(pk) AND attribute_not_exists(sk)',
    }))
  }

  async putBacktestJob(record: BacktestJobRecord): Promise<void> {
    await this.doc.send(new PutCommand({
      TableName: this.tableName,
      Item: record,
    }))
  }

  async getBacktestJob(athletePk: string, jobId: string): Promise<BacktestJobRecord | null> {
    const out = await this.doc.send(new GetCommand({
      TableName: this.tableName,
      Key: { pk: athletePk, sk: formatJobSortKey(jobId) },
    }))
    return (out.Item as BacktestJobRecord | undefined) || null
  }
}

export class InMemoryCustomFramesStore implements CustomFramesStore {
  private readonly items = new Map<string, MetricDefinitionRecord | BacktestJobRecord>()

  private key(pk: string, sk: string): string {
    return `${pk}::${sk}`
  }

  async listMetricRecords(athletePk: string): Promise<MetricDefinitionRecord[]> {
    const out: MetricDefinitionRecord[] = []
    for (const item of this.items.values()) {
      if (item.pk === athletePk && item.sk.startsWith('METRIC#')) {
        out.push(item as MetricDefinitionRecord)
      }
    }
    return out.sort((a, b) => a.sk.localeCompare(b.sk))
  }

  async listMetricVersions(athletePk: string, metricId: string): Promise<MetricDefinitionRecord[]> {
    const prefix = `METRIC#${metricId}#v`
    return (await this.listMetricRecords(athletePk))
      .filter(item => item.sk.startsWith(prefix))
      .sort((a, b) => b.version - a.version)
  }

  async getMetricVersion(athletePk: string, metricId: string, version: number): Promise<MetricDefinitionRecord | null> {
    const found = this.items.get(this.key(athletePk, formatMetricSortKey(metricId, version)))
    return (found as MetricDefinitionRecord | undefined) || null
  }

  async putMetricVersion(record: MetricDefinitionRecord): Promise<void> {
    const k = this.key(record.pk, record.sk)
    if (this.items.has(k)) {
      throw new AppError('This metric version already exists.', 409, 'VERSION_CONFLICT')
    }
    this.items.set(k, structuredClone(record))
  }

  async putBacktestJob(record: BacktestJobRecord): Promise<void> {
    this.items.set(this.key(record.pk, record.sk), structuredClone(record))
  }

  async getBacktestJob(athletePk: string, jobId: string): Promise<BacktestJobRecord | null> {
    const found = this.items.get(this.key(athletePk, formatJobSortKey(jobId)))
    return (found as BacktestJobRecord | undefined) || null
  }
}

interface RawLambdaResult {
  statusCode?: number
  data?: {
    schema_version: 'v1'
    rpe_table: string
    params_used: Record<string, number>
    series: Array<{ x?: string; date?: string; week_index?: number | null; value: number; label?: string; zone?: string }>
    summary: Record<string, number>
    sensitivity?: {
      perturbation_pct: number
      max_delta: number
      mean_spread: number
      band: Array<{ x: string; baseline: number; min: number; max: number; spread: number }>
      parameter_impacts?: Array<{ parameter: string; low_value: number; high_value: number; max_abs_shift: number }>
    } | null
    quick_correlation: {
      status: string
      sample_size: number
      spearman_rho: number | null
      pearson_r: number | null
      hit_rate: number | null
    }
  } | null
  error?: { code?: string; message?: string } | null
  errorMessage?: string
}

export class AwsLambdaFrameExecutor implements LambdaFrameExecutor {
  private readonly client: LambdaClient
  private readonly functionName: string

  constructor(functionName = process.env.CUSTOM_FRAME_RUNNER_FUNCTION || 'powerlifting-custom-frames') {
    this.functionName = functionName
    this.client = new LambdaClient({ region: process.env.AWS_REGION || DEFAULT_AWS_REGION })
  }

  async execute(input: LambdaInvocationInput): Promise<FrameExecutionResult> {
    const startedAt = Date.now()
    const response = await this.client.send(new InvokeCommand({
      FunctionName: this.functionName,
      InvocationType: 'RequestResponse',
      Payload: Buffer.from(JSON.stringify(input), 'utf8'),
    }))
    const rawText = response.Payload ? Buffer.from(response.Payload).toString('utf8') : '{}'
    const parsed = JSON.parse(rawText) as RawLambdaResult
    if (response.FunctionError || (parsed.statusCode && parsed.statusCode >= 400)) {
      const code = parsed.error?.code || 'LAMBDA_EXECUTION_ERROR'
      const msg = parsed.error?.message || parsed.errorMessage || 'Could not calculate this custom metric.'
      throw new AppError(msg, parsed.statusCode || 422, code)
    }
    if (!parsed.data) {
      throw new AppError('No result was returned for this custom metric.', 502, 'EMPTY_LAMBDA_RESULT')
    }
    const raw = parsed.data
    return {
      schema_version: raw.schema_version,
      rpe_table: input.rpe_table,
      definition_hash: computeDefinitionHash(input.spec, input.parameter_specs, input.schema_version),
      params_used: raw.params_used,
      series: raw.series.map(pt => ({
        x: pt.x,
        date: pt.date || pt.x,
        week: pt.x,
        week_index: pt.week_index ?? null,
        value: pt.value,
        label: pt.label,
        zone: pt.zone,
      })),
      summary: raw.summary,
      sensitivity: raw.sensitivity
        ? {
            delta: raw.sensitivity.perturbation_pct / 100,
            band: raw.sensitivity.band.map(b => ({
              x: b.x,
              date: b.x,
              baseline: b.baseline,
              lower: b.min,
              upper: b.max,
            })),
            parameter_impacts: raw.sensitivity.parameter_impacts || [],
          }
        : null,
      quick_correlation: {
        status: raw.quick_correlation.status,
        sample_size: raw.quick_correlation.sample_size,
        spearman_rho: raw.quick_correlation.spearman_rho,
        pearson_r: raw.quick_correlation.pearson_r,
        next_week_hit_rate: raw.quick_correlation.hit_rate,
        target: 'delta_e1rm_pct',
      },
      row_counts: {
        sets: input.frames.sets.length,
        sessions: input.frames.sessions.length,
        weekly_loads: input.frames.weekly_loads.length,
        competitions: input.frames.competitions.length,
        glossary_versions: input.frames.glossary_versions.length,
      },
      execution_ms: Date.now() - startedAt,
    }
  }
}

function mapEmrState(state: string | undefined): BacktestJobStatus {
  switch (state) {
    case 'SUBMITTED':
    case 'PENDING':
    case 'SCHEDULED':
      return 'queued'
    case 'RUNNING':
      return 'running'
    case 'SUCCESS':
      return 'succeeded'
    case 'CANCELLING':
    case 'CANCELLED':
      return 'cancelled'
    default:
      return 'failed'
  }
}

export class EmrServerlessBacktestExecutor implements SparkBacktestExecutor {
  private readonly emr: EMRServerlessClient
  private readonly s3: S3Client
  private readonly applicationId: string
  private readonly executionRoleArn: string
  private readonly dataBucket: string
  private readonly jobEntrypointUri: string
  private readonly cohortParquetUri: string

  constructor() {
    const region = process.env.AWS_REGION || DEFAULT_AWS_REGION
    this.emr = new EMRServerlessClient({ region })
    this.s3 = new S3Client({ region })
    this.applicationId = process.env.CUSTOM_FRAMES_EMR_APPLICATION_ID || ''
    this.executionRoleArn = process.env.CUSTOM_FRAMES_EMR_EXECUTION_ROLE_ARN || ''
    this.dataBucket = process.env.CUSTOM_FRAMES_DATA_BUCKET || ''
    this.jobEntrypointUri = process.env.CUSTOM_FRAMES_SPARK_ENTRYPOINT_URI || ''
    this.cohortParquetUri = process.env.CUSTOM_FRAMES_COHORT_PARQUET_URI || ''
  }

  async start(input: SparkBacktestStartInput): Promise<{
    emr_job_run_id: string
    input_s3_uri: string
    output_s3_uri: string
    status: BacktestJobStatus
  }> {
    if (!this.applicationId || !this.executionRoleArn || !this.dataBucket || !this.jobEntrypointUri) {
      throw new AppError(
        'Full-history backtesting is not available right now.',
        503,
        'EMR_NOT_CONFIGURED',
      )
    }
    const inputPrefix = `custom-frames-input/${input.athlete_pk}/${input.job_id}`
    const sliceKey = `${inputPrefix}/semantic_slice.json`
    const defKey = `${inputPrefix}/definition.json`
    const outputKey = `custom-frames-output/${input.athlete_pk}/${input.job_id}/report_card.json`

    await Promise.all([
      this.s3.send(new PutObjectCommand({
        Bucket: this.dataBucket,
        Key: sliceKey,
        Body: JSON.stringify(input.frames),
        ContentType: 'application/json',
      })),
      this.s3.send(new PutObjectCommand({
        Bucket: this.dataBucket,
        Key: defKey,
        Body: JSON.stringify({
          definition: input.definition,
          params: input.params,
          rpe_table: input.rpe_table,
        }),
        ContentType: 'application/json',
      })),
    ])

    const inputUri = `s3://${this.dataBucket}/${sliceKey}`
    const definitionUri = `s3://${this.dataBucket}/${defKey}`
    const outputUri = `s3://${this.dataBucket}/${outputKey}`
    const entryArgs = [
      '--athlete-pk', input.athlete_pk,
      '--job-id', input.job_id,
      '--input-uri', inputUri,
      '--definition-uri', definitionUri,
      '--output-bucket', this.dataBucket,
      '--holdout-weeks', String(input.holdout_weeks),
      '--prior-delta', String(input.prior_delta),
    ]
    if (this.cohortParquetUri) {
      entryArgs.push('--cohort-parquet-uri', this.cohortParquetUri)
    }

    const started = await this.emr.send(new StartJobRunCommand({
      applicationId: this.applicationId,
      executionRoleArn: this.executionRoleArn,
      name: `custom-frame-bt-${input.job_id}`.slice(0, 128),
      jobDriver: {
        sparkSubmit: {
          entryPoint: this.jobEntrypointUri,
          entryPointArguments: entryArgs,
        },
      },
    }))
    if (!started.jobRunId) {
      throw new AppError('Could not start the backtest. Please try again.', 502, 'EMR_START_FAILED')
    }
    return {
      emr_job_run_id: started.jobRunId,
      input_s3_uri: inputUri,
      output_s3_uri: outputUri,
      status: 'queued',
    }
  }

  async poll(job: BacktestJobRecord): Promise<{
    status: BacktestJobStatus
    error: string | null
    report_card: BacktestReportCard | null
  }> {
    if (!this.applicationId || !job.emr_job_run_id) {
      return { status: job.status, error: job.error, report_card: job.report_card }
    }
    const resp = await this.emr.send(new GetJobRunCommand({
      applicationId: this.applicationId,
      jobRunId: job.emr_job_run_id,
    }))
    const state = mapEmrState(resp.jobRun?.state)
    const stateDetails = resp.jobRun?.stateDetails || null
    if (state !== 'succeeded') {
      return {
        status: state,
        error: state === 'failed' ? (stateDetails || 'Backtest job failed') : null,
        report_card: null,
      }
    }
    if (!job.output_s3_uri) {
      return { status: 'failed', error: 'Backtest report is not available.', report_card: null }
    }
    const withoutScheme = job.output_s3_uri.replace(/^s3:\/\//, '')
    const slashIdx = withoutScheme.indexOf('/')
    const bucket = withoutScheme.slice(0, slashIdx)
    const key = withoutScheme.slice(slashIdx + 1)
    const obj = await this.s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
    const bodyText = obj.Body ? await obj.Body.transformToString() : ''
    const reportCard = JSON.parse(bodyText) as BacktestReportCard
    return { status: 'succeeded', error: null, report_card: reportCard }
  }
}
