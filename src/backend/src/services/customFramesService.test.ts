import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { autoScopeForRoute } from '../auth/scope'
import { errorHandler } from '../middleware/errorHandler'
import { createCustomFramesRouter } from '../routes/customFrames'
import { operationScope } from '../utils/operationScope'
import {
  InMemoryCustomFramesStore,
  type LambdaFrameExecutor,
  type LambdaInvocationInput,
  type SparkBacktestExecutor,
  type SparkBacktestStartInput,
} from './customFrames/adapters'
import {
  BUILTIN_TEMPLATES,
  computeDefinitionHash,
  validateFrameSpec,
} from './customFrames/catalog'
import type { BacktestJobRecord, BacktestReportCard, FrameExecutionResult } from './customFrames/types'
import { fetchAuthorizedSemanticSlice } from './customFrames/semanticSlice'
import { CustomFramesService } from './customFramesService'

class FakeLambdaFrameExecutor implements LambdaFrameExecutor {
  invocations: LambdaInvocationInput[] = []

  async execute(input: LambdaInvocationInput): Promise<FrameExecutionResult> {
    this.invocations.push(input)
    const count = Math.max(input.frames.weekly_loads.length, input.frames.sessions.length)
    const series = Array.from({ length: count }, (_, idx) => ({
      x: `W00${idx + 1}`,
      date: `2026-01-${String((idx + 1) * 5).padStart(2, '0')}`,
      week: `W00${idx + 1}`,
      week_index: idx + 1,
      value: Number((50 + idx * 3.5).toFixed(2)),
      label: 'ready',
      zone: 'ready',
    }))
    return {
      schema_version: 'v1',
      rpe_table: input.rpe_table,
      definition_hash: computeDefinitionHash(input.spec, input.parameter_specs, 'v1'),
      params_used: input.params,
      series,
      summary: { points: series.length, latest: series[series.length - 1]?.value ?? 0 },
      sensitivity: input.include_sensitivity
        ? {
            delta: 0.1,
            band: series.map(pt => ({ date: pt.date, lower: pt.value - 2, upper: pt.value + 2 })),
            parameter_impacts: [],
          }
        : null,
      quick_correlation: {
        status: 'ok',
        sample_size: Math.max(0, series.length - 1),
        spearman_rho: 0.65,
        pearson_r: 0.61,
        next_week_hit_rate: 0.75,
        target: 'delta_e1rm_pct',
      },
      row_counts: {
        sets: input.frames.sets.length,
        sessions: input.frames.sessions.length,
        weekly_loads: input.frames.weekly_loads.length,
        competitions: input.frames.competitions.length,
        glossary_versions: input.frames.glossary_versions.length,
      },
      execution_ms: 4,
    }
  }
}

function buildSampleOperations(capturedCalls: Array<{ name: string; payload: Record<string, unknown> }>) {
  return async (name: string, payload: Record<string, unknown>) => {
    capturedCalls.push({ name, payload })
    if (name === 'session_list_full') {
      return [1, 2, 3, 4].map(w => ({
        id: `s-${w}`,
        date: `2026-01-${String(w * 7).padStart(2, '0')}`,
        week_number: w,
        block_id: 'b1',
        phase: { name: 'strength' },
        session_rpe: 7.5 + w * 0.25,
        body_weight_kg: 83.0,
        wellness_mean: 4.0,
        completed: true,
        exercises: [
          {
            name: 'Competition Squat',
            set_rows: [{ kg: 185 + w * 5, reps: 4, rpe: 8, status: 'completed', e1rm_kg: 225 + w * 4 }],
          },
        ],
      }))
    }
    if (name === 'health_list_competitions') {
      return {
        competitions: [
          {
            date: '2026-05-01',
            body_weight_kg: 82.8,
            dots: 441.5,
            results: { squat_kg: 225, bench_kg: 150, deadlift_kg: 265, total_kg: 640 },
          },
        ],
      }
    }
    if (name === 'exercise_get_glossary') {
      return {
        exercises: [
          {
            name: 'Competition Squat',
            fatigue_profile: { axial: 0.9, neural: 0.85, peripheral: 0.7, systemic: 0.85 },
            lift_transfer: { squat: 1.0, bench: 0.0, deadlift: 0.25 },
            updated_at: '2026-01-01',
          },
        ],
      }
    }
    return null
  }
}

class FakeSparkExecutor implements SparkBacktestExecutor {
  startedInputs: SparkBacktestStartInput[] = []
  private polls = 0

  async start(input: SparkBacktestStartInput) {
    this.startedInputs.push(input)
    return {
      emr_job_run_id: `emr-${input.job_id}`,
      input_s3_uri: `s3://test-bucket/custom-frames-input/${input.athlete_pk}/${input.job_id}/semantic_slice.json`,
      output_s3_uri: `s3://test-bucket/custom-frames-output/${input.athlete_pk}/${input.job_id}/report_card.json`,
      status: 'queued' as const,
    }
  }

  async poll(job: BacktestJobRecord) {
    this.polls += 1
    if (this.polls === 1) {
      return { status: 'running' as const, error: null, report_card: null }
    }
    const card: BacktestReportCard = {
      report_schema_version: 'v1',
      schema_version: 'v1',
      job_id: job.job_id,
      athlete_pk: job.athlete_pk,
      metric_id: job.metric_id,
      version: job.version,
      definition_hash: job.definition_hash,
      rpe_table: job.rpe_table,
      params_used: {},
      generated_at: new Date().toISOString(),
      holdout_split: {
        status: 'ok',
        total_weeks: 32,
        requested_holdout_weeks: 20,
        train_weeks: 12,
        holdout_weeks: 20,
        holdout_start: '2025-08-01',
        holdout_end: '2025-12-19',
        holdout_warning: null,
      },
      outcomes: {
        delta_e1rm_pct: {
          status: 'ok',
          sample_size: 31,
          holdout_sample_size: 19,
          spearman_rho: 0.42,
          pearson_r: 0.39,
          train_spearman_rho: 0.45,
          holdout_spearman_rho: 0.4,
          calibration_drift: 0.05,
          next_week_hit_rate: 0.68,
          holdout_hit_rate: 0.65,
        },
      },
      prior_sensitivity: {
        delta: 0.15,
        runs: [
          { prior_shift: -0.15, spearman_rho: 0.39, next_week_hit_rate: 0.64 },
          { prior_shift: 0, spearman_rho: 0.42, next_week_hit_rate: 0.68 },
          { prior_shift: 0.15, spearman_rho: 0.44, next_week_hit_rate: 0.69 },
        ],
        min_spearman_rho: 0.39,
        max_spearman_rho: 0.44,
        rho_spread: 0.05,
        hit_rate_spread: 0.05,
        max_series_shift: 0.12,
        stability_grade: 'stable',
      },
      cohort_comparison: {
        status: 'ok',
        sample_size: 120,
        percentiles: { total_kg: 76.5, dots: 78.2 },
      },
      verdict: {
        grade: 'promising',
        summary: 'Stable holdout rank association.',
        holdout_spearman_rho: 0.4,
        next_week_hit_rate: 0.65,
        stability_grade: 'stable',
      },
    }
    return { status: 'succeeded' as const, error: null, report_card: card }
  }
}

test('immutable versioning, hash determinism, and cross-athlete isolation', async () => {
  const store = new InMemoryCustomFramesStore()
  const service = new CustomFramesService({ store, lambdaExecutor: new FakeLambdaFrameExecutor() })
  const inol = BUILTIN_TEMPLATES.find(t => t.id === 'inol')!

  const v1 = await service.createMetricVersion('athlete-a', {
    metric_id: 'my_inol',
    name: 'My INOL',
    description: 'First version',
    forked_from: 'inol',
    parameters: inol.parameters,
    spec: inol.spec,
  })
  assert.equal(v1.version, 1)
  assert.equal(v1.definition_hash, computeDefinitionHash(inol.spec, inol.parameters, 'v1'))

  const v2 = await service.createMetricVersion('athlete-a', {
    metric_id: 'my_inol',
    name: 'My INOL v2',
    description: 'Tighter cap',
    forked_from: 'inol',
    parameters: inol.parameters.map(p => (p.name === 'cap_threshold' ? { ...p, default: 3.2 } : p)),
    spec: { ...inol.spec, lift_filter: 'squat' },
  })
  assert.equal(v2.version, 2)
  assert.notEqual(v2.definition_hash, v1.definition_hash)

  const versionsA = await service.listMetricVersions('athlete-a', 'my_inol')
  assert.equal(versionsA.length, 2)
  assert.equal(versionsA[0].version, 2)
  assert.equal(versionsA[1].version, 1)
  assert.equal(versionsA[1].name, 'My INOL')

  const metricsB = await service.listMetrics('athlete-b')
  assert.equal(metricsB.length, 0)
})

test('declarative spec validation and parameter bounds reject invalid definitions', async () => {
  const store = new InMemoryCustomFramesStore()
  const service = new CustomFramesService({ store, lambdaExecutor: new FakeLambdaFrameExecutor() })
  const inol = BUILTIN_TEMPLATES.find(t => t.id === 'inol')!

  assert.throws(
    () => validateFrameSpec({ source: 'unknown_table', kind: 'weighted_sum', terms: [] }, []),
    { name: 'AppError' },
  )
  assert.throws(
    () => validateFrameSpec({
      source: 'sets',
      kind: 'weighted_sum',
      terms: [{ field: 'bogus_field', agg: 'mean', weight: 1, scale: 1, offset: 0, normalize: 'none' }],
    }, []),
    { name: 'AppError' },
  )

  await assert.rejects(
    () => service.createMetricVersion('athlete-a', {
      name: 'Bad bounds',
      parameters: [{ name: 'w', label: 'W', default: 5, min: 0, max: 2, step: 0.1, unit: 'x' }],
      spec: inol.spec,
    }),
    /default must be within/,
  )

  await assert.rejects(
    () => service.previewFrame('athlete-a', {
      spec: inol.spec,
      parameters: inol.parameters,
      params: { stimulus_multiplier: 9.5 },
    }),
    /outside/,
  )
})

test('semantic slice strictly scopes reads to authenticated athlete and invokes Rust Lambda payload', async () => {
  const calls: Array<{ name: string; payload: Record<string, unknown> }> = []
  const store = new InMemoryCustomFramesStore()
  const executor = new FakeLambdaFrameExecutor()
  const service = new CustomFramesService({
    store,
    lambdaExecutor: executor,
    invokeOperation: buildSampleOperations(calls),
  })
  const readiness = BUILTIN_TEMPLATES.find(t => t.id === 'readiness')!
  const result = await service.previewFrame('person_scoped_123', {
    spec: readiness.spec,
    parameters: readiness.parameters,
    params: { tsb_weight: 1.2 },
  })
  assert.equal(result.schema_version, 'v1')
  assert.equal(result.series.length, 4)
  assert.equal(executor.invocations.length, 1)
  assert.equal(executor.invocations[0].spec.kind, 'weighted_sum')
  assert.equal(calls.length, 3)
  for (const call of calls) {
    assert.equal(call.payload.pk, 'person_scoped_123')
  }
})

test('Tier-2 backtest job starts, transitions to succeeded, and isolates jobs by athlete', async () => {
  const calls: Array<{ name: string; payload: Record<string, unknown> }> = []
  const store = new InMemoryCustomFramesStore()
  const spark = new FakeSparkExecutor()
  const service = new CustomFramesService({
    store,
    lambdaExecutor: new FakeLambdaFrameExecutor(),
    sparkExecutor: spark,
    invokeOperation: buildSampleOperations(calls),
  })
  const tpl = BUILTIN_TEMPLATES.find(t => t.id === 'fatigue_index')!
  const saved = await service.createMetricVersion('athlete-a', {
    metric_id: 'fi_custom',
    name: 'FI Custom',
    parameters: tpl.parameters,
    spec: tpl.spec,
  })
  const job = await service.startBacktest('athlete-a', saved.metric_id, { version: 1 })
  assert.equal(job.status, 'queued')
  assert.equal(spark.startedInputs.length, 1)
  assert.equal(spark.startedInputs[0].athlete_pk, 'athlete-a')

  const poll1 = await service.getBacktestJob('athlete-a', job.job_id)
  assert.equal(poll1.status, 'running')
  assert.equal(poll1.report_card, null)

  const poll2 = await service.getBacktestJob('athlete-a', job.job_id)
  assert.equal(poll2.status, 'succeeded')
  assert.equal(poll2.report_card?.verdict.grade, 'promising')
  assert.equal(poll2.report_card?.prior_sensitivity.delta, 0.15)

  await assert.rejects(() => service.getBacktestJob('athlete-b', job.job_id), /not found/i)
})

test('customFramesRouter enforces global scope RBAC blocking read-only writes and backtests', async () => {
  const originalFetch = globalThis.fetch
  let grantWrite = false
  globalThis.fetch = (async (input, init) => {
    const req = new Request(input, init)
    if (req.url.endsWith('/operations/access_context')) {
      return Response.json({
        permissions: grantWrite ? ['analytics:read', 'analytics:write'] : ['analytics:read'],
      })
    }
    return Response.json({})
  }) as typeof fetch

  const store = new InMemoryCustomFramesStore()
  const spark = new FakeSparkExecutor()
  const service = new CustomFramesService({
    store,
    lambdaExecutor: new FakeLambdaFrameExecutor(),
    sparkExecutor: spark,
    invokeOperation: buildSampleOperations([]),
  })
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.mapped_pk = 'athlete-auth-1'
    req.actor_mapped_pk = 'person-auth-1'
    req.user = {
      discord_id: '',
      username: 'tester',
      avatar: null,
      actor_mapped_pk: 'person-auth-1',
      identity: {
        issuer: 'https://auth.example.test',
        provider: 'authentik',
        sub: 'sub-1',
        username: 'tester',
        display_name: 'tester',
        avatar: null,
        groups: [],
        roles: ['athlete'],
        active_role: 'athlete',
        email: null,
      },
    }
    operationScope.run({ athlete: 'athlete-auth-1', person: 'person-auth-1' }, next)
  })
  app.use(autoScopeForRoute())
  app.use('/api/custom-frames', createCustomFramesRouter(service))
  app.use(errorHandler)

  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/custom-frames`

    const tplRes = await originalFetch(`${base}/templates`)
    assert.equal(tplRes.status, 200)
    const tplBody = await tplRes.json() as { data: { templates: unknown[] } }
    assert.equal(tplBody.data.templates.length, 5)

    const inol = BUILTIN_TEMPLATES[0]
    const blockedCreate = await originalFetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        metric_id: 'blocked_metric',
        name: 'Blocked',
        parameters: inol.parameters,
        spec: inol.spec,
      }),
    })
    assert.equal(blockedCreate.status, 403)

    grantWrite = true
    const created = await originalFetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        metric_id: 'allowed_metric',
        name: 'Allowed',
        parameters: inol.parameters,
        spec: inol.spec,
      }),
    })
    assert.equal(created.status, 201)

    grantWrite = false
    const blockedBacktest = await originalFetch(`${base}/allowed_metric/backtest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(blockedBacktest.status, 403)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})

test('fetchAuthorizedSemanticSlice excludes timed and distance exercises from sets, e1rm_kg, and weekly_loads', async () => {
  const { slice } = await fetchAuthorizedSemanticSlice('athlete-cardio', async (name) => {
    if (name === 'session_list_full') {
      return [
        {
          id: 's-1',
          date: '2026-02-02',
          week_number: 1,
          block_id: 'b1',
          phase: { name: 'strength' },
          completed: true,
          exercises: [
            {
              name: 'Competition Squat',
              set_rows: [{ kg: 180, reps: 5, rpe: 8, status: 'completed' }],
            },
            {
              name: 'Air Bike',
              rep_unit: 'minutes',
              reps: 10,
              distance_km: 4.27,
              kg: 50,
              load_source: 'duration',
              set_rows: [{ kg: 50, reps: 10, rpe: 7, status: 'completed' }],
            },
            {
              name: 'Treadmill Run',
              distance_km: 5,
              kg: 20,
              load_source: 'distance',
              set_rows: [{ kg: 20, reps: 1, status: 'completed' }],
            },
            {
              name: 'Row Erg',
              sets_data: [{ reps: 1, kg: 30, rpe: 7, distance_km: 2 }],
              set_rows: [{ kg: 30, reps: 1, status: 'completed' }],
            },
            {
              name: 'Bike Intervals',
              set_plan: [{ reps: 1, kg: 25, distance_km: 1.5 }],
              set_rows: [{ kg: 25, reps: 1, status: 'completed' }],
            },
            {
              name: 'Plank',
              duration_minutes: 2,
              kg: 20,
              set_rows: [{ kg: 20, reps: 2, status: 'completed' }],
            },
          ],
        },
      ]
    }
    if (name === 'health_list_competitions') return { competitions: [] }
    if (name === 'exercise_get_glossary') return { exercises: [] }
    return null
  })

  assert.equal(slice.sets.length, 1)
  assert.equal(slice.sets[0].exercise_name, 'Competition Squat')
  assert.equal(slice.sets[0].lift, 'squat')
  assert.ok(slice.sets[0].e1rm_kg > 0)
  assert.equal(slice.weekly_loads.length, 1)
  assert.ok(slice.weekly_loads[0].raw_inol_squat > 0)
  assert.equal(slice.weekly_loads[0].raw_inol_bench, 0)
  assert.equal(slice.weekly_loads[0].raw_inol_deadlift, 0)
})
