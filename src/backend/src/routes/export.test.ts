import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { autoScopeForRoute } from '../auth/scope'
import { resolvePk, requireWriteAuth } from '../middleware/auth'
import { errorHandler } from '../middleware/errorHandler'
import { exportRouter } from './export'
import { analyticsServiceRouter } from './analyticsService'

test('current block, past block, and lifetime PDF export routes forward requests and return PDF bytes', async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; body: Record<string, unknown> }> = []
  const samplePdf = Buffer.from('%PDF-1.4\n%%EOF\n')

  globalThis.fetch = (async (input, init) => {
    const request = new Request(input, init)
    const body = (await request.clone().json().catch(() => ({}))) as Record<string, unknown>
    if (request.url.endsWith('/operations/access_context')) {
      return Response.json({
        is_self: true,
        permissions: ['program:read', 'analytics:read'],
      })
    }
    calls.push({ url: request.url, body })
    if (request.url.endsWith('/operations/export_program_history')) {
      return Response.json({
        filename: 'prep-block_W1-W4.pdf',
        format: 'pdf',
        content_base64: samplePdf.toString('base64'),
      })
    }
    if (request.url.endsWith('/operations/analytics.export')) {
      return Response.json({
        content_base64: samplePdf.toString('base64'),
        content_type: 'application/pdf',
        content_disposition: 'attachment; filename="block-analysis-past-block.pdf"',
      })
    }
    if (request.url.endsWith('/operations/analytics.lifetime_export')) {
      return Response.json({
        content_base64: samplePdf.toString('base64'),
        content_type: 'application/pdf',
        content_disposition: 'attachment; filename="lifetime-report.pdf"',
      })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as typeof fetch

  const app = express()
  app.use(resolvePk, requireWriteAuth, autoScopeForRoute())
  app.use('/api/export', exportRouter)
  app.use('/api/analytics', analyticsServiceRouter)
  app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')

  try {
    await once(server, 'listening')
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const headers = { 'X-Selected-Athlete-Pk': 'athlete-1' }

    const current = await originalFetch(`${base}/api/export/pdf?block=current&week_start=1&week_end=4`, { headers })
    assert.equal(current.status, 200)
    assert.equal(current.headers.get('content-type'), 'application/pdf')
    assert.equal(current.headers.get('content-disposition'), 'attachment; filename="prep-block_W1-W4.pdf"')
    assert.equal(Buffer.from(await current.arrayBuffer()).toString(), samplePdf.toString())

    const block = await originalFetch(`${base}/api/analytics/blocks/past_block/export/pdf`, { headers })
    assert.equal(block.status, 200)
    assert.equal(block.headers.get('content-type'), 'application/pdf')
    assert.equal(block.headers.get('content-disposition'), 'attachment; filename="block-analysis-past-block.pdf"')
    assert.equal(Buffer.from(await block.arrayBuffer()).toString(), samplePdf.toString())

    const lifetime = await originalFetch(`${base}/api/analytics/lifetime/export/pdf`, { headers })
    assert.equal(lifetime.status, 200)
    assert.equal(lifetime.headers.get('content-type'), 'application/pdf')
    assert.equal(lifetime.headers.get('content-disposition'), 'attachment; filename="lifetime-report.pdf"')
    assert.equal(Buffer.from(await lifetime.arrayBuffer()).toString(), samplePdf.toString())

    const invalidBlock = await originalFetch(`${base}/api/analytics/blocks/past_block/export/csv`, { headers })
    assert.equal(invalidBlock.status, 400)

    const invalidLifetime = await originalFetch(`${base}/api/analytics/lifetime/export/csv`, { headers })
    assert.equal(invalidLifetime.status, 400)

    assert.equal(calls.length, 3)
    assert.equal(calls[0].body.format, 'pdf')
    assert.equal(calls[0].body.week_start, 1)
    assert.equal(calls[0].body.week_end, 4)
    assert.equal(calls[1].body.blockKey, 'past_block')
    assert.equal(calls[1].body.format, 'pdf')
    assert.equal(calls[2].body.format, 'pdf')
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})
