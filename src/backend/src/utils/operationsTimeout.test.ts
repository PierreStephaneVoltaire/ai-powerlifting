import assert from 'node:assert/strict'
import test from 'node:test'
import { operationScope } from './operationScope'

process.env.POWERLIFTING_SERVICE_BASE_URL = 'http://service'

test('applies a 30 second timeout to operation, job poll, and generation requests', async () => {
  const { callOperationAs, pollJob, readGeneration } = await import('./operations')
  const originalFetch = globalThis.fetch
  const originalTimeout = AbortSignal.timeout
  const timeouts: number[] = []
  AbortSignal.timeout = ((milliseconds: number) => {
    timeouts.push(milliseconds)
    return new AbortController().signal
  }) as typeof AbortSignal.timeout
  globalThis.fetch = (async (_input, init) => {
    assert.ok(init?.signal instanceof AbortSignal)
    return Response.json({ result: { content: { ok: true } } })
  }) as typeof fetch
  try {
    await callOperationAs('program_get', {}, { athlete: 'athlete', person: 'person' })
    await pollJob('job', 'operation', 'person', 'athlete', 'http://service')
    await operationScope.run({ athlete: 'athlete', person: 'person' }, () => readGeneration('generation', 'athlete'))
    assert.deepEqual(timeouts, [30_000, 30_000, 30_000])
  } finally {
    globalThis.fetch = originalFetch
    AbortSignal.timeout = originalTimeout
  }
})
