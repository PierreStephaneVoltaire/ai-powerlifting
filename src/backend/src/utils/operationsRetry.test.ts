import assert from 'node:assert/strict'
import test from 'node:test'

process.env.POWERLIFTING_SERVICE_BASE_URL = 'http://service'

test('retries transient 503 upstream connect error on idempotent read operations', async () => {
  const { callOperationAs } = await import('./operations')
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (async () => {
    calls += 1
    if (calls <= 2) {
      return new Response('upstream connect error or disconnect/reset before headers. reset reason: connection failure', {
        status: 503,
      })
    }
    return Response.json({ ok: true })
  }) as typeof fetch

  try {
    const result = await callOperationAs('program_get', {}, { athlete: 'athlete', person: 'person' })
    assert.deepEqual(result, { ok: true })
    assert.equal(calls, 3)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('stops after bounded retries on persistent transient 503', async () => {
  const { callOperationAs } = await import('./operations')
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (async () => {
    calls += 1
    return new Response('upstream connect error or disconnect/reset before headers', { status: 503 })
  }) as typeof fetch

  try {
    await assert.rejects(
      () => callOperationAs('program_get', {}, { athlete: 'athlete', person: 'person' }),
      (error: any) => error?.statusCode === 503,
    )
    assert.equal(calls, 3)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('does not retry transient 503 on non-idempotent operations', async () => {
  const { callOperationAs } = await import('./operations')
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (async () => {
    calls += 1
    return new Response('upstream connect error or disconnect/reset before headers', { status: 503 })
  }) as typeof fetch

  try {
    await assert.rejects(
      () => callOperationAs('program_update_meta_field', { field: 'a', value: 1 }, { athlete: 'athlete', person: 'person' }),
      (error: any) => error?.statusCode === 503,
    )
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('does not retry non-transient 503 responses', async () => {
  const { callOperationAs } = await import('./operations')
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (async () => {
    calls += 1
    return Response.json({ error: 'service maintenance' }, { status: 503 })
  }) as typeof fetch

  try {
    await assert.rejects(
      () => callOperationAs('program_get', {}, { athlete: 'athlete', person: 'person' }),
      (error: any) => error?.statusCode === 503,
    )
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('retries transient ECONNRESET fetch errors on idempotent read operations', async () => {
  const { callOperationAs } = await import('./operations')
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (async () => {
    calls += 1
    if (calls === 1) {
      const error = new TypeError('fetch failed')
      ;(error as any).cause = { code: 'ECONNRESET' }
      throw error
    }
    return Response.json({ recovered: true })
  }) as typeof fetch

  try {
    const result = await callOperationAs('program_get', {}, { athlete: 'athlete', person: 'person' })
    assert.deepEqual(result, { recovered: true })
    assert.equal(calls, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})
