import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import redis = require('redis')
import { autoScopeForRoute } from '../auth/scope'
import { requireWriteAuth, resolvePk } from '../middleware/auth'
import { errorHandler } from '../middleware/errorHandler'
import { normalizeSettings } from '../services/userSettings'
import { programsRouter } from './programs'

test('session-plan forwards session and exercise swaps without touching the athlete log', async (t) => {
  const cacheClient = {
    on: () => {},
    connect: async () => cacheClient,
    sMembers: async () => [],
    del: async () => 0,
  }
  t.mock.method(redis, 'createClient', () => cacheClient)

  const originalFetch = globalThis.fetch
  const calls: Array<{ path: string; method: string; body: unknown }> = []
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const path = new URL(request.url).pathname
    assert.equal(request.headers.get('X-Person-Pk'), 'coach')
    assert.equal(request.headers.get('X-Athlete-Pk'), 'selected-athlete')
    if (path.endsWith('/operations/access_context')) {
      return Response.json({ permissions: ['program:write', 'sessions:write'] })
    }
    calls.push({ path: path.slice(path.lastIndexOf('/operations/')), method: request.method, body: await request.json() })
    return Response.json({})
  })

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.settings = normalizeSettings({ pk: 'coach', username: 'coach', roles: ['coach'] })
    req.user = {
      actor_mapped_pk: 'coach', discord_id: '', username: 'coach', avatar: null,
      identity: {
        issuer: 'https://localhost', provider: 'authentik', sub: 'coach', username: 'coach',
        display_name: 'Coach', avatar: null, groups: [], roles: ['coach'],
      },
    }
    next()
  })
  app.use(resolvePk, requireWriteAuth, autoScopeForRoute())
  app.use('/api/programs', programsRouter)
  app.use(errorHandler)

  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const { port } = server.address() as AddressInfo
    const date = '2026-12-21'
    const url = `http://127.0.0.1:${port}/api/programs/current/designer/${date}/1/session-plan`
    const primary = { name: 'Competition squat', sets: 3, reps: 5, kg: 130 }
    const pause = { name: 'Pause squat', sets: 3, reps: 3, kg: 120, coach_notes: 'Pause for two counts' }
    const fullSessionSwap = {
      planned_exercises: [pause],
      coach_notes: 'Technique day',
      alternatives: [{ id: 'primary', label: 'Competition day', coach_notes: 'Use commands', planned_exercises: [primary] }],
    }
    const exerciseSwap = {
      planned_exercises: [{ ...pause, alternatives: [{ id: 'competition-squat', label: 'Competition squat', ...primary }] }],
    }
    const swapRequests = [{ ...fullSessionSwap, session_id: 'session-1' }, exerciseSwap]

    for (const plan of swapRequests) {
      const response = await originalFetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Selected-Athlete-Pk': 'selected-athlete' },
        body: JSON.stringify({ ...plan, exercises: [{ name: 'Logged squat' }], session_notes: 'Athlete notes', pk: 'not-selected' }),
      })
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), { data: { success: true }, error: null })
    }

    assert.deepEqual(calls, [
      { path: '/operations/session_patch', method: 'POST', body: { date, index: 1, session_id: 'session-1', patch: fullSessionSwap } },
      { path: '/operations/session_patch', method: 'POST', body: { date, index: 1, patch: exerciseSwap } },
    ])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
