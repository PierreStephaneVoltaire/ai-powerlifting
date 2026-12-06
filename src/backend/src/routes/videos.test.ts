import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { generateKeyPairSync } from 'node:crypto'
import { autoScopeForRoute } from '../auth/scope'
import { resolvePk, requireWriteAuth } from '../middleware/auth'
import { errorHandler } from '../middleware/errorHandler'
import { videosRouter } from './videos'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })

test('videos router loads under Express 5 and serves /media-url JSON for public keys, private keys and the no-CDN fallback', async () => {
  const originalFetch = globalThis.fetch
  const resolveCalls: Array<Record<string, unknown>> = []
  const cdnEnv = {
    MEDIA_CDN_BASE_URL: 'https://media.example.net',
    MEDIA_SIGNING_KEY_PAIR_ID: 'K1',
    MEDIA_SIGNING_PRIVATE_KEY: privateKey,
  }

  globalThis.fetch = (async (input, init) => {
    const request = new Request(input, init)
    if (request.url.endsWith('/operations/access_context')) {
      return Response.json({ is_self: true, permissions: ['videos:read', 'videos:write'] })
    }
    if (request.url.endsWith('/operations/video_media_resolve')) {
      const body = JSON.parse((await request.text()) || '{}') as Record<string, unknown>
      resolveCalls.push(body)
      if (body.s3_key === 'sessions/foreign.mp4') return Response.json({ detail: 'Media key is not attached to this athlete' }, { status: 403 })
      return new Response(JSON.stringify(String(body.s3_key)), { headers: { 'content-type': 'application/json' } })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as typeof fetch

  const app = express()
  app.use(resolvePk, requireWriteAuth, autoScopeForRoute())
  app.use('/api/videos', videosRouter)
  app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')

  try {
    await once(server, 'listening')
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const headers = { 'X-Selected-Athlete-Pk': 'athlete-1' }

    Object.assign(process.env, cdnEnv)
    const publicUrl = await originalFetch(`${base}/api/videos/media-url/thumbnails/2026-05-16/a b.jpg`, { headers })
    assert.equal(publicUrl.status, 200)
    const publicBody = (await publicUrl.json()) as { data: { url: string; expiresAt: number | null; cacheSeconds: number }; error: string | null }
    assert.equal(publicBody.data.url, 'https://media.example.net/thumbnails/2026-05-16/a%20b.jpg')
    assert.equal(publicBody.data.expiresAt, null)
    assert.equal(publicBody.data.cacheSeconds, 86400)
    assert.equal(publicBody.error, null)

    const signed = await originalFetch(`${base}/api/videos/media-url/sessions/set-1.mp4`, { headers })
    assert.equal(signed.status, 200)
    assert.equal(signed.headers.get('cache-control'), 'private, max-age=3600')
    const signedBody = (await signed.json()) as { data: { url: string; expiresAt: number; cacheSeconds: number }; error: string | null }
    assert.equal(signedBody.data.url.split('?')[0], 'https://media.example.net/sessions/set-1.mp4')
    assert.ok(signedBody.data.url.includes('&Signature='))
    assert.ok(signedBody.data.url.includes('&Key-Pair-Id=K1'))
    assert.ok(signedBody.data.expiresAt > Math.floor(Date.now() / 1000))
    assert.equal(signedBody.data.cacheSeconds, 3600)
    assert.deepEqual(resolveCalls[0], { pk: 'athlete-1', s3_key: 'sessions/set-1.mp4' })

    const forbidden = await originalFetch(`${base}/api/videos/media-url/sessions/foreign.mp4`, { headers })
    assert.equal(forbidden.status, 403)

    delete process.env.MEDIA_CDN_BASE_URL
    delete process.env.MEDIA_SIGNING_KEY_PAIR_ID
    delete process.env.MEDIA_SIGNING_PRIVATE_KEY
    const fallback = await originalFetch(`${base}/api/videos/media-url/sessions/set-1.mp4`, { headers: { ...headers, 'x-forwarded-proto': 'https' } })
    assert.equal(fallback.status, 200)
    assert.equal(fallback.headers.get('cache-control'), 'private, no-store')
    const fallbackBody = (await fallback.json()) as { data: { url: string; expiresAt: number | null; cacheSeconds: number }; error: string | null }
    assert.equal(fallbackBody.data.url, `${base.replace('http://', 'https://')}/api/videos/media/sessions/set-1.mp4`)
    assert.equal(fallbackBody.data.expiresAt, null)
    assert.equal(fallbackBody.data.cacheSeconds, 0)

    const invalid = await originalFetch(`${base}/api/videos/media-url/a..b`, { headers })
    assert.equal(invalid.status, 400)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})
