import assert from 'node:assert/strict'
import test from 'node:test'
import { operationScope } from './operationScope'

process.env.POWERLIFTING_SERVICE_BASE_URL = 'http://service'
process.env.LITELLM_BASE_URL = 'http://litellm.test:4000'
process.env.LITELLM_GUARDRAIL_API_KEY = 'guardrail-test-key'
process.env.LOBEHUB_BASE_URL = 'http://lobechat.test:3210'
process.env.LOBEHUB_BOT_ID = 'nolift-bot'
process.env.LOBEHUB_WEBHOOK_SECRET = 'whsec_forwarding_test'

let callOperation: typeof import('./operations').callOperation
let invokeSpecialistJson: typeof import('./agent').invokeSpecialistJson
async function load() {
  callOperation = (await import('./operations')).callOperation
  invokeSpecialistJson = (await import('./agent')).invokeSpecialistJson
}

test('a domain service denial surfaces as the operation error', async () => {
  await load()
  const original = globalThis.fetch
  const calls: Request[] = []
  globalThis.fetch = (async (input, init) => {
    calls.push(new Request(input, init))
    return Response.json({ detail: { code: 'forbidden', message: 'Not permitted' } }, { status: 403 })
  }) as typeof fetch
  try {
    await assert.rejects(operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => callOperation('session_patch', { session_id: 'session-1' })), /Not permitted/)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'http://service/sessions/operations/session_patch')
  } finally { globalThis.fetch = original }
})

test('dispatches operation calls through the registry with scoped body', async () => {
  await load()
  const calls: Request[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input, init) => {
    calls.push(new Request(input, init))
    return Response.json({ ok: true })
  }) as typeof fetch
  try {
    await operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => callOperation('program_get', { pk: 'athlete-1' }))
    assert.equal(calls[0].url, 'http://service/program/operations/program_get')
    assert.equal(calls[0].headers.get('X-Athlete-Pk'), 'athlete-1')
    assert.equal(calls[0].headers.has('X-PL-Principal'), false)
    assert.deepEqual(await calls[0].json(), { pk: 'athlete-1' })
  } finally { globalThis.fetch = original }
})

test('forwards composite analytics operations through the typed analytics service', async () => {
  await load()
  const calls: Request[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input, init) => {
    calls.push(new Request(input, init))
    return Response.json({ ok: true })
  }) as typeof fetch
  try {
    await operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => callOperation('analytics.manifest', { pk: 'athlete-1', window: 'current' }))
    assert.equal(calls[0].url, 'http://service/analytics/operations/analytics.manifest')
    assert.deepEqual(await calls[0].json(), { pk: 'athlete-1', window: 'current' })
  } finally { globalThis.fetch = original }
})

test('does not let a composite operation choose a different authenticated athlete', async () => {
  await load()
  const calls: Request[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input, init) => {
    calls.push(new Request(input, init))
    return Response.json({ ok: true })
  }) as typeof fetch
  try {
    await operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => callOperation('analytics.manifest', { pk: 'athlete-2' }))
    assert.equal(calls[0].headers.get('X-Athlete-Pk'), 'athlete-1')
  } finally { globalThis.fetch = original }
})

test('forwards active IF job scope to domain operations', async () => {
  await load()
  const calls: Request[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input, init) => {
    calls.push(new Request(input, init))
    return Response.json({ ok: true })
  }) as typeof fetch
  try {
    await operationScope.run({ athlete: 'athlete-1', person: 'person-1', ifJobId: 'job-1' }, () => callOperation('analytics.manifest', {}))
    assert.equal(calls[0].headers.get('X-IF-Turn-Id'), 'job-1')
    assert.equal(calls[0].headers.get('X-PL-Nested-Operation'), 'true')
  } finally { globalThis.fetch = original }
})

test('uses the authenticated scope instead of a forwarded athlete payload', async () => {
  await load()
  const calls: Request[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input, init) => {
    calls.push(new Request(input, init))
    return Response.json({ ok: true })
  }) as typeof fetch
  try {
    await operationScope.run(
      { athlete: 'athlete-1', person: 'person-1' },
      () => callOperation('program_get', { pk: 'athlete-2' }),
    )
    assert.equal(calls[0].headers.get('X-Athlete-Pk'), 'athlete-1')
    assert.equal(calls[0].headers.get('X-Person-Pk'), 'person-1')
  } finally { globalThis.fetch = original }
})

test('fails terminal jobs and submits inference once', async () => {
  await load()
  const original = globalThis.fetch
  let submissions = 0
  const pollUrls: string[] = []
  globalThis.fetch = (async (input) => {
    const url = String(input)
    if (url.includes('/v1/jobs/')) {
      pollUrls.push(url)
      return new Response(JSON.stringify({ status: 'failed', error: { message: 'cancelled' } }), { status: 200 })
    }
    if (url.includes('/operations/')) return new Response(JSON.stringify({ job_id: 'failed-job', status: 'queued' }), { status: 200 })
    if (url.startsWith('http://litellm.test:4000/guardrails/apply_guardrail')) return new Response(JSON.stringify({ response_text: 'ok' }), { status: 200 })
    if (url.includes('/api/agent/webhooks/custom/')) {
      submissions += 1
      return new Response(JSON.stringify({ status: 'failed', error: 'cancelled' }), { status: 202 })
    }
    return new Response(JSON.stringify({ status: 'failed', error: { message: 'cancelled' } }), { status: 200 })
  }) as typeof fetch
  try {
    await assert.rejects(operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => callOperation('correlation_analysis', { pk: 'athlete-1' })), /failed/)
    assert.deepEqual(pollUrls, ['http://service/analytics-ai/v1/jobs/failed-job/result'])
    assert.equal(!process.env.IF_API_URL, true)
    await assert.rejects(operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => invokeSpecialistJson('powerlifting_coach', 'return a result', 'conversation-1')), /failed/)
    assert.equal(submissions, 1)
  } finally { globalThis.fetch = original }
})
