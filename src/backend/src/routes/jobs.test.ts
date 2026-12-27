import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { errorHandler } from '../middleware/errorHandler'
import { resolvePk, requireWriteAuth } from '../middleware/auth'
import { autoScopeForRoute } from '../auth/scope'
import { signLobeHubWebhook } from '../utils/lobehubWebhook'
import { jobsRouter } from './jobs'
import { lobehubWebhookRouter } from './lobehubWebhook'

const WEBHOOK_SECRET = 'whsec_jobs_test'
const LOBE_BASE = 'http://lobechat-jobs.test:3210'
const LITELLM_BASE = 'http://litellm-jobs.test:4000'

process.env.LOBEHUB_BASE_URL = LOBE_BASE
process.env.LOBEHUB_BOT_ID = 'nolift-bot'
process.env.LOBEHUB_WEBHOOK_SECRET = WEBHOOK_SECRET
process.env.LITELLM_BASE_URL = LITELLM_BASE
process.env.LITELLM_GUARDRAIL_API_KEY = 'guardrail-api-key'

function buildApp(personPk: string) {
  const app = express()
  app.use('/internal/webhooks/lobehub', lobehubWebhookRouter)
  app.use(express.json())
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
  app.use(resolvePk, requireWriteAuth, autoScopeForRoute())
  app.use('/api/jobs', jobsRouter)
  app.use(errorHandler)
  return app
}

async function start(app: ReturnType<typeof buildApp>) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = (server.address() as AddressInfo).port
  return { server, base: `http://127.0.0.1:${port}` }
}

test('jobs route submits domain job via signed webhook, blocks cross-athlete scope, and serves result/cancel', async () => {
  const originalFetch = globalThis.fetch
  let webhookBody: Record<string, unknown> | undefined
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.url.endsWith('/operations/access_context')) {
      return Response.json({ is_self: false, permissions: ['settings:read', 'settings:write'] })
    }
    if (request.url.startsWith(LITELLM_BASE)) {
      return Response.json({ response_text: 'ok' }, { status: 200 })
    }
    if (request.url.startsWith(LOBE_BASE) && request.url.includes('/api/agent/webhooks/custom/')) {
      webhookBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return Response.json({ ok: true, threadId: 'thread-job-1' }, { status: 202 })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('athlete-1')
  let server: ReturnType<typeof app.listen> | undefined
  try {
    const started = await start(app)
    server = started.server
    const headers = { 'X-Test-Person-Pk': 'athlete-1', 'content-type': 'application/json' }

    const conflict = await originalFetch(`${started.base}/api/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: 'domain',
        payload: { domain: 'imports', operation: 'import_parse', arguments: { athlete: 'athlete-2' } },
      }),
    })
    assert.equal(conflict.status, 403)

    const submit = await originalFetch(`${started.base}/api/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: 'domain',
        payload: { domain: 'analytics-ai', operation: 'generate_report', arguments: { athlete: 'athlete-1' } },
      }),
    })
    assert.equal(submit.status, 202)
    const job = await submit.json() as { job_id: string; status: string; topic_id: string; conversation_id: string }
    assert.equal(job.status, 'queued')
    assert.equal(job.topic_id, 'thread-job-1')
    assert.equal(webhookBody?.type, 'message')
    const sentMessage = webhookBody?.message as Record<string, unknown>
    assert.equal(sentMessage.isDirect, true)
    assert.equal(sentMessage.conversationId, job.conversation_id)
    assert.equal((JSON.parse(String(sentMessage.text)) as Record<string, unknown>).domain, 'analytics-ai')

    const pending = await originalFetch(`${started.base}/api/jobs/${job.job_id}/result`, { headers })
    assert.equal(pending.status, 202)

    const callbackBody = JSON.stringify({
      id: 'evt_job_1',
      type: 'bot.message.updated',
      botId: 'nolift-bot',
      createdAt: '2026-12-27T01:00:05Z',
      data: {
        attachments: [],
        conversationId: job.conversation_id,
        isDirect: true,
        messageId: 'm1',
        replyTo: null,
        text: '{"summary":"done"}',
        threadId: 'thread-job-1',
      },
    })
    const signed = signLobeHubWebhook(callbackBody, WEBHOOK_SECRET)
    const cb = await originalFetch(`${started.base}/internal/webhooks/lobehub`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-lobehub-signature': signed.signature,
        'x-lobehub-timestamp': signed.timestamp,
      },
      body: callbackBody,
    })
    assert.equal(cb.status, 200)

    const done = await originalFetch(`${started.base}/api/jobs/${job.job_id}/result`, { headers })
    assert.equal(done.status, 200)
    const doneBody = await done.json() as { status: string; result?: { content?: string } }
    assert.equal(doneBody.status, 'succeeded')
    assert.equal(doneBody.result?.content, '{"summary":"done"}')
  } finally {
    server?.closeAllConnections()
    if (server) {
      const activeServer = server
      await new Promise<void>((resolve) => activeServer.close(() => resolve()))
    }
    globalThis.fetch = originalFetch
  }
})
