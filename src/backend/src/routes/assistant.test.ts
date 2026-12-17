import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { errorHandler } from '../middleware/errorHandler'
import { resolvePk, requireWriteAuth } from '../middleware/auth'
import { autoScopeForRoute } from '../auth/scope'
import { assistantRouter } from './assistant'

function buildApp(personPk?: string) {
  const app = express()
  app.use(express.json())
  if (personPk) {
    app.use((_req, _res, next) => {
      const req = _req as { settings?: unknown; user?: unknown }
      req.settings = { pk: personPk, mapped_pk: personPk, username: 'tester', roles: [], active_role: '' }
      req.user = {
        actor_mapped_pk: personPk,
        discord_id: '',
        username: 'tester',
        avatar: null,
        identity: {
          issuer: 'https://localhost',
          provider: 'authentik',
          sub: 'sub-1',
          username: 'tester',
          display_name: 'Tester',
          avatar: null,
          groups: [],
          roles: [],
          active_role: null,
        },
      }
      next()
    })
  }
  app.use(resolvePk, requireWriteAuth, autoScopeForRoute())
  app.use('/api/assistant', assistantRouter)
  app.use(errorHandler)
  return app
}

async function start(app: ReturnType<typeof buildApp>) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = (server.address() as AddressInfo).port
  return { server, base: `http://127.0.0.1:${port}` }
}

function accessContext() {
  return Response.json({ is_self: false, permissions: ['settings:read', 'settings:write'] })
}

function assistantBase() {
  return 'http://pl-assistant.powerlifting.svc.cluster.local:8000'
}

test('turns forwards valid model and reasoning_effort to pl-assistant', async () => {
  const originalFetch = globalThis.fetch
  let assistantBody: Record<string, unknown> | undefined
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.url.endsWith('/operations/access_context')) return accessContext()
    if (typeof request.url === 'string' && request.url.startsWith(assistantBase())) {
      if (init?.body) assistantBody = JSON.parse(init.body as string) as Record<string, unknown>
      return Response.json({ id: 'turn-1', status: 'queued' }, { status: 202 })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('person-1')
  let server: any
  let base: string
  try {
    ;({ server, base } = await start(app))
    const res = await originalFetch(`${base}/api/assistant/conversations/general/turns`, {
      method: 'POST',
      headers: { 'X-Test-Person-Pk': 'person-1', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], model: 'pl-strong', reasoning_effort: 'high' }),
    })
    assert.equal(res.status, 202)
    assert.ok(assistantBody)
    assert.equal(assistantBody.model, 'pl-strong')
    assert.equal(assistantBody.reasoning_effort, 'high')
    assert.equal(assistantBody.athlete, 'person-1')
    assert.equal(assistantBody.surface, 'general')
    assert.deepEqual(assistantBody.messages, [{ role: 'user', content: 'hello' }])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})

test('turns omits empty or absent model and reasoning_effort', async () => {
  const originalFetch = globalThis.fetch
  let assistantBody: Record<string, unknown> | undefined
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.url.endsWith('/operations/access_context')) return accessContext()
    if (typeof request.url === 'string' && request.url.startsWith(assistantBase())) {
      if (init?.body) assistantBody = JSON.parse(init.body as string) as Record<string, unknown>
      return Response.json({ id: 'turn-1', status: 'queued' }, { status: 202 })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('person-1')
  let server: any
  let base: string
  try {
    ;({ server, base } = await start(app))
    const res = await originalFetch(`${base}/api/assistant/conversations/general/turns`, {
      method: 'POST',
      headers: { 'X-Test-Person-Pk': 'person-1', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], model: '', reasoning_effort: '' }),
    })
    assert.equal(res.status, 202)
    assert.ok(assistantBody)
    assert.equal(assistantBody.model, undefined)
    assert.equal(assistantBody.reasoning_effort, undefined)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})

test('turns rejects a non-pl model override', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const request = new Request(input)
    if (request.url.endsWith('/operations/access_context')) return accessContext()
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('person-1')
  let server: any
  let base: string
  try {
    ;({ server, base } = await start(app))
    const res = await originalFetch(`${base}/api/assistant/conversations/general/turns`, {
      method: 'POST',
      headers: { 'X-Test-Person-Pk': 'person-1', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], model: 'openrouter/fable-5.2' }),
    })
    assert.equal(res.status, 422)
    const body = await res.json()
    assert.equal(body.error, 'Unsupported model override')
    assert.equal(body.code, 'VALIDATION')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})

test('turns rejects an invalid reasoning_effort', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const request = new Request(input)
    if (request.url.endsWith('/operations/access_context')) return accessContext()
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('person-1')
  let server: any
  let base: string
  try {
    ;({ server, base } = await start(app))
    const res = await originalFetch(`${base}/api/assistant/conversations/general/turns`, {
      method: 'POST',
      headers: { 'X-Test-Person-Pk': 'person-1', 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], reasoning_effort: 'ultra' }),
    })
    assert.equal(res.status, 422)
    const body = await res.json()
    assert.equal(body.error, 'Unsupported thinking level')
    assert.equal(body.code, 'VALIDATION')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})