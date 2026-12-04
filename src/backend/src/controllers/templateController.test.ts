import assert from 'node:assert/strict'
import { test } from 'node:test'
import { operationScope } from '../utils/operationScope'

test('evaluateTemplate returns 202 with durable job immediately without blocking on job polling', async () => {
  process.env.POWERLIFTING_SERVICE_BASE_URL = 'http://template-controller-test'
  const { evaluateTemplate } = await import('./templateController')
  const originalFetch = globalThis.fetch
  const calls: string[] = []
  globalThis.fetch = (async (input) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith('/operations/template_evaluate')) {
      return new Response(JSON.stringify({ job_id: 'job-eval-1', status: 'queued' }), { status: 202 })
    }
    throw new Error(`Unexpected request ${url}`)
  }) as typeof fetch

  let statusCode = 200
  let body: unknown
  const response = {
    status(code: number) {
      statusCode = code
      return this
    },
    json(value: unknown) {
      body = value
      return this
    },
  }

  try {
    await operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => evaluateTemplate(
      {
        params: { sk: encodeURIComponent('template#1') },
        body: { context: 'meet prep' },
        mapped_pk: 'athlete-1',
        actor_mapped_pk: 'person-1',
        user: { username: 'lifter' },
      } as any,
      response as any,
    ))
    assert.equal(statusCode, 202)
    assert.deepEqual(body, { job_id: 'job-eval-1', status: 'queued' })
    assert.equal(calls.length, 1)
    assert.ok(calls[0].endsWith('/operations/template_evaluate'))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('evaluateTemplate preserves upstream AppError status codes', async () => {
  process.env.POWERLIFTING_SERVICE_BASE_URL = 'http://template-controller-test'
  const { evaluateTemplate } = await import('./templateController')
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({ detail: { code: 'forbidden', message: 'Not allowed' } }), { status: 403 })) as typeof fetch

  const response = { status() { return this }, json(value: unknown) { return value } }
  try {
    await assert.rejects(
      operationScope.run({ athlete: 'athlete-1', person: 'person-1' }, () => evaluateTemplate(
        { params: { sk: 'template#1' }, body: {}, mapped_pk: 'athlete-1' } as any,
        response as any,
      )),
      (error: any) => error.statusCode === 403 && error.code === 'forbidden' && error.message === 'Not allowed',
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
