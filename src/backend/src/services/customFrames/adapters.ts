import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import {
  EMRServerlessClient,
  GetJobRunCommand,
  StartJobRunCommand,
} from '@aws-sdk/client-emr-serverless'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { AppError } from '../../middleware/errorHandler'
import type {
  BacktestJobRecord,
  BacktestJobStatus,
  BacktestReportCard,
  FrameExecutionResult,
  MetricDefinitionRecord,
  ParameterSpec,
  SemanticSliceV1,
} from './types'

export interface CustomFramesStore {
  listMetricRecords(athletePk: string): Promise<MetricDefinitionRecord[]>
  listMetricVersions(athletePk: string, metricId: string): Promise<MetricDefinitionRecord[]>
  getMetricVersion(athletePk: string, metricId: string, version: number): Promise<MetricDefinitionRecord | null>
  putMetricVersion(record: MetricDefinitionRecord): Promise<void>
  putBacktestJob(record: BacktestJobRecord): Promise<void>
  getBacktestJob(athletePk: string, jobId: string): Promise<BacktestJobRecord | null>
}

export interface LambdaInvocationInput {
  source_code: string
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
    this.doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' }))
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
      throw new AppError('Metric version already exists and is immutable', 409, 'VERSION_CONFLICT')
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

export class AwsLambdaFrameExecutor implements LambdaFrameExecutor {
  private readonly client: LambdaClient
  private readonly functionName: string

  constructor(functionName = process.env.CUSTOM_FRAME_RUNNER_FUNCTION || 'pl-custom-frame-runner') {
    this.functionName = functionName
    this.client = new LambdaClient({ region: process.env.AWS_REGION || 'us-east-1' })
  }

  async execute(input: LambdaInvocationInput): Promise<FrameExecutionResult> {
    const response = await this.client.send(new InvokeCommand({
      FunctionName: this.functionName,
      InvocationType: 'RequestResponse',
      Payload: Buffer.from(JSON.stringify(input), 'utf8'),
    }))
    const rawText = response.Payload ? Buffer.from(response.Payload).toString('utf8') : '{}'
    const parsed = JSON.parse(rawText) as {
      statusCode?: number
      data?: FrameExecutionResult | null
      error?: { code?: string; message?: string } | null
      errorMessage?: string
    }
    if (response.FunctionError || (parsed.statusCode && parsed.statusCode >= 400)) {
      const code = parsed.error?.code || 'LAMBDA_EXECUTION_ERROR'
      const msg = parsed.error?.message || parsed.errorMessage || 'Custom frame execution failed'
      throw new AppError(msg, parsed.statusCode || 422, code)
    }
    if (!parsed.data) {
      throw new AppError('Custom frame runner returned empty result', 502, 'EMPTY_LAMBDA_RESULT')
    }
    return { ...parsed.data, rpe_table: input.rpe_table }
  }
}

export class LocalPythonTestFrameExecutor implements LambdaFrameExecutor {
  private readonly runnerDir: string

  constructor(runnerDir = resolve(__dirname, '../../../../lambda/custom-frame-runner')) {
    this.runnerDir = runnerDir
  }

  async execute(input: LambdaInvocationInput): Promise<FrameExecutionResult> {
    const script = [
      'import json, sys',
      `sys.path.insert(0, ${JSON.stringify(this.runnerDir)})`,
      'import handler',
      'event = json.loads(sys.stdin.read())',
      'print(json.dumps(handler.lambda_handler(event)))',
    ].join('\n')
    const proc = spawnSync('python3', ['-c', script], {
      input: JSON.stringify(input),
      encoding: 'utf8',
      timeout: 15000,
    })
    if (proc.status !== 0) {
      throw new AppError(`Local frame runner failed: ${proc.stderr || proc.stdout}`, 422, 'LOCAL_RUNNER_FAILED')
    }
    const parsed = JSON.parse(proc.stdout) as {
      statusCode: number
      data: FrameExecutionResult | null
      error: { code: string; message: string } | null
    }
    if (parsed.statusCode >= 400 || !parsed.data) {
      throw new AppError(
        parsed.error?.message || 'Frame execution failed',
        parsed.statusCode || 422,
        parsed.error?.code || 'EXECUTION_ERROR',
      )
    }
    return { ...parsed.data, rpe_table: input.rpe_table }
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
    const region = process.env.AWS_REGION || 'us-east-1'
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
        'EMR Serverless backtest runner is not configured in this environment',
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
      throw new AppError('EMR Serverless did not return a jobRunId', 502, 'EMR_START_FAILED')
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
      return { status: 'failed', error: 'Missing report card S3 URI', report_card: null }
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
