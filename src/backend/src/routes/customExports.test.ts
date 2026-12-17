import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { resolvePk, requireWriteAuth } from '../middleware/auth'
import { autoScopeForRoute } from '../auth/scope'
import { errorHandler } from '../middleware/errorHandler'
import { isReadOnlyPost, findRouteRule } from '../auth/scopes'
import { customExportsRouter } from './customExports'

function buildApp(personPk?: string) {
  const app = express()
  app.use(rateLimit({ windowMs: 60_000, limit: 1_000, standardHeaders: false, legacyHeaders: false }))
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
  app.use('/api/custom-exports', customExportsRouter)
  app.use(errorHandler)
  return app
}

async function start(app: ReturnType<typeof buildApp>) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = (server.address() as AddressInfo).port
  return { server, base: `http://127.0.0.1:${port}` }
}

test('scope rules: custom-exports maps to program scope; preview and validate are read-only POSTs', () => {
  const fields = findRouteRule('GET', '/api/custom-exports/fields')
  assert.equal(fields?.scope, 'program')
  assert.equal(fields?.access, 'read')
  const run = findRouteRule('POST', '/api/custom-exports/export-1/run')
  assert.equal(run?.scope, 'program')
  assert.equal(run?.access, 'write')
  const gdriveDisconnect = findRouteRule('DELETE', '/api/custom-exports/integrations/google-drive')
  assert.equal(gdriveDisconnect?.scope, 'program')
  assert.equal(gdriveDisconnect?.access, 'write')
  assert.equal(isReadOnlyPost('POST', '/api/custom-exports/preview'), true)
  assert.equal(isReadOnlyPost('POST', '/api/custom-exports/validate'), true)
  assert.equal(isReadOnlyPost('POST', '/api/custom-exports/run'), false)
  assert.equal(isReadOnlyPost('GET', '/api/custom-exports/preview'), false)
})

test('every route wires through to the expected pl-export operation', async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; body: Record<string, unknown> | undefined }> = []
  const sampleXlsx = Buffer.from('PK\x03\x04sample')
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    let body: Record<string, unknown> | undefined
    if (init?.body) {
      if (typeof init.body === 'string') {
        try { body = JSON.parse(init.body) as Record<string, unknown> } catch { body = {} }
      } else if (init.body instanceof FormData) {
        body = {}
        for (const [key, value] of init.body.entries()) body[key] = value
      }
    }
    calls.push({ url: request.url, body })
    if (request.url.endsWith('/operations/access_context')) {
      return Response.json({ is_self: false, permissions: ['program:read', 'program:write'] })
    }
    const op = request.url.split('/operations/')[1]
    if (op === 'custom_export_gdrive_auth_url') {
      return Response.json({ auth_url: 'https://accounts.google.com/o/oauth2/v2/auth' })
    }
    if (op === 'custom_export_run') {
      if ((body as Record<string, unknown> | undefined)?.destination) {
        return Response.json({ status: 'synced', spreadsheet_id: '1Bxi', write_mode: 'sync_missing_weeks' })
      }
      const spec = (body as Record<string, unknown> | undefined)?.spec as Record<string, unknown> | undefined
      const format = (spec?.format as string) || 'xlsx'
      if (format === 'md') {
        return Response.json({
          filename: 'plan.md',
          content_type: 'text/markdown',
          content_disposition: 'attachment; filename="plan.md"',
          content_base64: Buffer.from('# Plan\n\n| date | lift |\n| --- | --- |\n| 2026-11-02 | Squat |\n| 2026-11-09 | Bench |\n').toString('base64'),
        })
      }
      return Response.json({
        filename: 'plan.xlsx',
        content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        content_disposition: 'attachment; filename="plan.xlsx"',
        content_base64: sampleXlsx.toString('base64'),
      })
    }
    if (op && op.startsWith('custom_export_')) {
      return Response.json({ ok: true, operation: op, echo: body })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('person-1')
  const appAnon = buildApp()
  let server: any
  let serverAnon: any
  let base: string
  let baseAnon: string
  try {
    ;({ server, base } = await start(app))
    ;({ server: serverAnon, base: baseAnon } = await start(appAnon))
    const authHeaders = { 'X-Test-Person-Pk': 'person-1' }

    const fields = await originalFetch(`${base}/api/custom-exports/fields`, { headers: authHeaders })
    assert.equal(fields.status, 200)

    const list = await originalFetch(`${base}/api/custom-exports/`, { headers: authHeaders })
    assert.equal(list.status, 200)

    const get = await originalFetch(`${base}/api/custom-exports/export-1`, { headers: authHeaders })
    assert.equal(get.status, 200)
    assert.equal((await get.json()).echo.export_id, 'export-1')

    const form = new FormData()
    form.append('file', new Blob(['sheet'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'template.xlsx')
    form.append('instructions', 'highlight day 1')
    form.append('datasets', JSON.stringify({ sessions: true }))
    form.append('spec', '{}')
    form.append('format', 'xlsx')
    const validate = await originalFetch(`${base}/api/custom-exports/validate`, { method: 'POST', body: form })
    assert.equal(validate.status, 200)
    const validateBody = await validate.json()
    assert.equal(validateBody.operation, 'custom_export_validate')
    assert.equal(validateBody.echo.filename, 'template.xlsx')
    assert.equal(typeof validateBody.echo.base64_content, 'string')
    assert.equal(validateBody.echo.instructions, 'highlight day 1')
    assert.equal(validateBody.echo.pk, undefined)

    const validateNoFile = await originalFetch(`${base}/api/custom-exports/validate`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ instructions: 'text only', format: 'md' }),
    })
    assert.equal(validateNoFile.status, 200)
    assert.equal((await validateNoFile.json()).operation, 'custom_export_validate')

    const create = await originalFetch(`${base}/api/custom-exports/`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ format: 'xlsx', datasets: { sessions: true } }),
    })
    assert.equal(create.status, 201)
    const createBody = await create.json()
    assert.equal(createBody.operation, 'custom_export_save')
    assert.equal(createBody.echo.pk, undefined)

    const update = await originalFetch(`${base}/api/custom-exports/export-1`, {
      method: 'PUT',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ format: 'csv' }),
    })
    assert.equal(update.status, 200)
    const updateBody = await update.json()
    assert.equal(updateBody.operation, 'custom_export_save')
    assert.equal(updateBody.echo.export_id, 'export-1')
    assert.equal(updateBody.echo.pk, undefined)

    const del = await originalFetch(`${base}/api/custom-exports/export-1`, { method: 'DELETE', headers: authHeaders })
    assert.equal(del.status, 200)
    const delBody = await del.json()
    assert.equal(delBody.operation, 'custom_export_delete')
    assert.equal(delBody.echo.export_id, 'export-1')
    assert.equal(delBody.echo.pk, undefined)

    const preview = await originalFetch(`${base}/api/custom-exports/preview`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(preview.status, 200)
    const previewBody = await preview.json()
    assert.equal(previewBody.operation, 'custom_export_preview')
    assert.equal(previewBody.echo.pk, 'person-1')

    const runDownload = await originalFetch(`${base}/api/custom-exports/export-1/run`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(runDownload.status, 200)
    assert.equal(runDownload.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    assert.equal(runDownload.headers.get('content-disposition'), 'attachment; filename="plan.xlsx"')
    assert.equal(Buffer.from(await runDownload.arrayBuffer()).toString(), sampleXlsx.toString())

    const runSync = await originalFetch(`${base}/api/custom-exports/export-1/run`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ destination: { provider: 'google_sheets' } }),
    })
    assert.equal(runSync.status, 200)
    assert.equal((await runSync.json()).status, 'synced')

    const runDraft = await originalFetch(`${base}/api/custom-exports/draft/run`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ spec: { version: 1, format: 'md', datasets: { sessions: true }, layout: { mode: 'single_sheet' }, mappings: [{ dataset: 'sessions', sheet_target: 'Export', granularity: 'session', group_by: 'flat', overflow_policy: 'truncate_with_warning', columns: [{ col: 'A', header: 'date', field: 'session.date' }] }] } }),
    })
    assert.equal(runDraft.status, 200)
    assert.equal(runDraft.headers.get('content-type'), 'text/markdown')
    const runDraftContent = await runDraft.text()
    assert.ok(runDraftContent.includes('2026-11-02') || runDraftContent.includes('Squat') || runDraftContent.includes('Bench'))

    const status = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/status`, { headers: authHeaders })
    assert.equal(status.status, 200)
    assert.equal((await status.json()).operation, 'custom_export_gdrive_status')

    const connect = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/connect`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(connect.status, 200)
    assert.equal((await connect.json()).auth_url, 'https://accounts.google.com/o/oauth2/v2/auth')
    const connectCalls = calls.filter((c) => c.url.endsWith('/operations/custom_export_gdrive_auth_url'))
    assert.equal(connectCalls.length, 1)
    assert.equal(connectCalls[0].body?.person_pk, 'person-1')
    assert.equal(connectCalls[0].body?.return_to, '/custom-exports')
    assert.equal(typeof connectCalls[0].body?.cookie_nonce, 'string')
    const setCookie = connect.headers.get('set-cookie') as string
    assert.match(setCookie, /nolift_gdrive_nonce=[A-Za-z0-9_-]{22}/)
    assert.ok(setCookie.includes('HttpOnly'))
    assert.ok(setCookie.includes('SameSite=Lax'))
    assert.ok(setCookie.includes('Max-Age=600'))
    assert.ok(setCookie.includes('Path=/'))
    assert.equal(setCookie.includes('Secure'), process.env.NODE_ENV === 'production')

    const connectAnon = await originalFetch(`${baseAnon}/api/custom-exports/integrations/google-drive/connect`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(connectAnon.status, 401)

    const picker = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/picker-token`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(picker.status, 200)
    assert.equal(picker.headers.get('cache-control'), 'no-store')
    assert.equal((await picker.json()).operation, 'custom_export_gdrive_picker_token')

    const sheet = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/create-sheet`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Peaking Plan', write_mode: 'replace_sheet' }),
    })
    assert.equal(sheet.status, 200)
    assert.equal((await sheet.json()).operation, 'custom_export_gdrive_create_sheet')

    const disconnectRes = await originalFetch(`${base}/api/custom-exports/integrations/google-drive`, {
      method: 'DELETE',
      headers: authHeaders,
    })
    assert.equal(disconnectRes.status, 200)
    assert.equal((await disconnectRes.json()).operation, 'custom_export_gdrive_disconnect')
  } finally {
    server.closeAllConnections()
    serverAnon.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await new Promise<void>((resolve) => serverAnon.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})

test('callback: rejects unauthenticated and missing nonce (401)', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const request = new Request(input)
    if (request.url.endsWith('/operations/access_context')) {
      return Response.json({ is_self: false, permissions: ['program:read', 'program:write'] })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp()
  let server: any
  let base: string
  try {
    ;({ server, base } = await start(app))

    const noAuth = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/callback?code=c&state=s`, {
      headers: { cookie: 'nolift_gdrive_nonce=abc' },
    })
    assert.equal(noAuth.status, 401)

    const app2 = buildApp('person-1')
    const server2 = app2.listen(0, '127.0.0.1')
    await once(server2, 'listening')
    const base2 = `http://127.0.0.1:${(server2.address() as AddressInfo).port}`
    try {
      const noNonce = await originalFetch(`${base2}/api/custom-exports/integrations/google-drive/callback?code=c&state=s`, {
        headers: { 'X-Test-Person-Pk': 'person-1' },
      })
      assert.equal(noNonce.status, 401)
    } finally {
      server2.closeAllConnections()
      await new Promise<void>((resolve) => server2.close(() => resolve()))
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})

test('callback: connected redirect on success, error redirect on operation failure, clears nonce cookie', async () => {
  const originalFetch = globalThis.fetch
  let callbackBody: Record<string, unknown> | undefined
  let fail = false
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.url.endsWith('/operations/access_context')) {
      return Response.json({ is_self: false, permissions: ['program:read', 'program:write'] })
    }
    const op = request.url.split('/operations/')[1]
    if (op === 'custom_export_gdrive_callback') {
      callbackBody = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
      if (fail) return Response.json({ error: 'invalid_grant' }, { status: 400 })
      return Response.json({ connected: true, email: 'user@example.com' })
    }
    return Response.json({ error: 'unexpected url' }, { status: 404 })
  }) as unknown as typeof fetch

  const app = buildApp('person-1')
  let server: any
  let base: string
  try {
    ;({ server, base } = await start(app))

    const ok = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/callback?code=code-1&state=state-1`, {
      headers: { 'X-Test-Person-Pk': 'person-1', cookie: 'nolift_gdrive_nonce=nonce-1' },
      redirect: 'manual',
    })
    assert.equal(ok.status, 302)
    assert.equal(ok.headers.get('location'), '/custom-exports?gdrive=connected')
    assert.equal(callbackBody?.code, 'code-1')
    assert.equal(callbackBody?.state, 'state-1')
    assert.equal(callbackBody?.cookie_nonce, 'nonce-1')
    assert.equal(callbackBody?.person_pk, 'person-1')
    const cleared = ok.headers.get('set-cookie') as string
    assert.ok(cleared.includes('nolift_gdrive_nonce='))
    assert.ok(cleared.includes('Max-Age=0'))

    fail = true
    const err = await originalFetch(`${base}/api/custom-exports/integrations/google-drive/callback?code=code-2&state=state-2`, {
      headers: { 'X-Test-Person-Pk': 'person-1', cookie: 'nolift_gdrive_nonce=nonce-2' },
      redirect: 'manual',
    })
    assert.equal(err.status, 302)
    assert.equal(err.headers.get('location'), '/custom-exports?gdrive=error')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    globalThis.fetch = originalFetch
  }
})
