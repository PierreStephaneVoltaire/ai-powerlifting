import assert from 'node:assert/strict'
import test from 'node:test'
import { createSign, generateKeyPairSync, randomUUID, sign as cryptoSign } from 'crypto'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { verifyNativeToken, configureNativeAuthentication } from './nativeAuth'
import { requireUserOptional, resolvePk } from '../middleware/auth'
import { errorHandler } from '../middleware/errorHandler'
import { resetJwksCache } from './jwks'
import { operationScope } from '../utils/operationScope'

const NATIVE_ISSUER = 'https://auth.example/application/o/nolift-mobile/'
const CANONICAL_ISSUER = 'https://auth.example/application/o/nolift-powerlifting/'
const NATIVE_CLIENT = 'nolift-mobile'
const JWKS_URL = 'https://auth.example/application/o/nolift-mobile/jwks/'

interface KeyMaterial {
  kid: string
  privatePem: string
  jwk: Record<string, unknown>
}

function makeKey(): KeyMaterial {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>
  const kid = randomUUID()
  return { kid, privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), jwk: { ...jwk, kid, use: 'sig', alg: 'RS256' } }
}

function b64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url')
}

function signToken(key: KeyMaterial, claims: Record<string, unknown>, headerOverrides: Record<string, unknown> = {}): string {
  const header = { alg: 'RS256', typ: 'at+jwt', kid: key.kid, ...headerOverrides }
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`
  const signature = createSign('RSA-SHA256').update(signingInput).sign(key.privatePem)
  return `${signingInput}.${signature.toString('base64url')}`
}

function baseClaims(key: KeyMaterial, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: NATIVE_ISSUER,
    aud: NATIVE_CLIENT,
    azp: NATIVE_CLIENT,
    sub: 'subject-1',
    scope: 'openid email profile offline_access groups roles powerlifting_identity',
    exp: Math.floor(Date.now() / 1000) + 600,
    ...overrides,
  }
}

function mockJwks(keys: KeyMaterial[]): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url === JWKS_URL) {
      return Response.json({ keys: keys.map(k => k.jwk) }, { headers: { 'cache-control': 'max-age=600' } })
    }
    return original(input as RequestInfo | URL, init)
  }) as typeof fetch
  return () => { globalThis.fetch = original }
}

test.beforeEach(() => {
  process.env.NATIVE_AUTHENTIK_ISSUER_URL = NATIVE_ISSUER
  process.env.NATIVE_AUTHENTIK_CLIENT_ID = NATIVE_CLIENT
  process.env.NATIVE_AUTHENTIK_JWKS_URL = JWKS_URL
  process.env.AUTHENTIK_ISSUER_URL = CANONICAL_ISSUER
  resetJwksCache()
})

test('accepts a valid native access token and canonicalizes the issuer', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    const identity = await verifyNativeToken(signToken(key, baseClaims(key)))
    assert.equal(identity.sub, 'subject-1')
    assert.equal(identity.provider, 'authentik')
    assert.equal(identity.issuer, CANONICAL_ISSUER)
    assert.equal(identity.username, 'authentik_subject-1')
  } finally { restore() }
})

test('rejects a token signed by an unknown key', async () => {
  const signing = makeKey()
  const serving = makeKey()
  const restore = mockJwks([serving])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(signing, baseClaims(signing))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('refreshes the JWKS cache when a token uses a rotated key', async () => {
  const initial = makeKey()
  const rotated = makeKey()
  const original = globalThis.fetch
  let served = [initial]
  let fetchCount = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url === JWKS_URL) {
      fetchCount += 1
      return Response.json({ keys: served.map(k => k.jwk) }, { headers: { 'cache-control': 'max-age=600' } })
    }
    return original(input as RequestInfo | URL, init)
  }) as typeof fetch
  try {
    const initialIdentity = await verifyNativeToken(signToken(initial, baseClaims(initial)))
    assert.equal(initialIdentity.sub, 'subject-1')
    assert.equal(fetchCount, 1)

    served = [rotated]
    const rotatedIdentity = await verifyNativeToken(signToken(rotated, baseClaims(rotated)))
    assert.equal(rotatedIdentity.sub, 'subject-1')
    assert.equal(fetchCount, 2)
  } finally { globalThis.fetch = original }
})

test('verifies an ES256 access token using IEEE P1363 signatures', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'ec-key', use: 'sig', alg: 'ES256' }
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url === JWKS_URL) return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=600' } })
    return original(input as RequestInfo | URL, init)
  }) as typeof fetch
  try {
    const claims = { iss: NATIVE_ISSUER, aud: NATIVE_CLIENT, azp: NATIVE_CLIENT, sub: 'subject-1', scope: 'openid email profile offline_access groups roles powerlifting_identity', exp: Math.floor(Date.now() / 1000) + 600 }
    const header = { alg: 'ES256', typ: 'at+jwt', kid: 'ec-key' }
    const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`
    const signature = cryptoSign('sha256', Buffer.from(signingInput), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    const token = `${signingInput}.${signature.toString('base64url')}`
    const identity = await verifyNativeToken(token)
    assert.equal(identity.sub, 'subject-1')
    assert.equal(identity.issuer, CANONICAL_ISSUER)
  } finally { globalThis.fetch = original }
})

test('rejects a tampered payload', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    const token = signToken(key, baseClaims(key))
    const [header, , signature] = token.split('.')
    const forged = `${header}.${b64url(JSON.stringify({ ...baseClaims(key), sub: 'attacker' }))}.${signature}`
    await assert.rejects(() => verifyNativeToken(forged), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('rejects a wrong issuer', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { iss: 'https://evil.example/' }))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('rejects a token whose audience is not the native client', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { aud: 'nolift-powerlifting', azp: 'nolift-powerlifting' }))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('accepts azp-only audience binding', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    const identity = await verifyNativeToken(signToken(key, baseClaims(key, { aud: undefined, azp: NATIVE_CLIENT })))
    assert.equal(identity.sub, 'subject-1')
  } finally { restore() }
})

test('rejects an expired token', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { exp: Math.floor(Date.now() / 1000) - 1 }))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('rejects a token with no expiry', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { exp: undefined }))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('rejects a not-yet-valid token', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { nbf: Math.floor(Date.now() / 1000) + 3600 }))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('accepts a token whose nbf is in the past', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    const identity = await verifyNativeToken(signToken(key, baseClaims(key, { nbf: Math.floor(Date.now() / 1000) - 60 })))
    assert.equal(identity.sub, 'subject-1')
  } finally { restore() }
})

test('rejects a token with no subject', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { sub: undefined }))), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('rejects an ID token presented as an access token', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { scope: undefined, at_hash: 'abc' }))), /ID tokens are not accepted/)
  } finally { restore() }
})

test('rejects a token with no scope claim (ID token shape)', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key, { scope: undefined }))), /ID tokens are not accepted/)
  } finally { restore() }
})

test('rejects an unsupported algorithm', async () => {
  const key = makeKey()
  const restore = mockJwks([key])
  try {
    await assert.rejects(() => verifyNativeToken(signToken(key, baseClaims(key), { alg: 'none' })), { code: 'AUTH_REQUIRED', statusCode: 401 })
  } finally { restore() }
})

test('rejects a malformed token', async () => {
  await assert.rejects(() => verifyNativeToken('not-a-jwt'), { code: 'AUTH_REQUIRED', statusCode: 401 })
})

test('native middleware resolves identity, strips spoofed headers and denies anonymous private access', async () => {
  const key = makeKey()
  const restoreJwks = mockJwks([key])
  const originalFetch = globalThis.fetch
  const resolveCalls: Request[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url === JWKS_URL) return Response.json({ keys: [key.jwk] }, { headers: { 'cache-control': 'max-age=600' } })
    const request = new Request(input as RequestInfo | URL, init)
    resolveCalls.push(request)
    return Response.json({ settings: { pk: 'person-native', mapped_pk: 'own-athlete', username: 'native-person', roles: ['athlete'] }, created: false })
  }) as typeof fetch

  const app = express()
  configureNativeAuthentication(app)
  app.use(requireUserOptional, resolvePk)
  app.all('/api/profiles', (req, res) => res.json({ person: req.actor_mapped_pk, athlete: req.mapped_pk, identity: req.user?.identity.sub, issuer: req.user?.identity.issuer, scope: operationScope.getStore()?.person }))
  app.use(errorHandler)

  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/profiles`

    const anonymous = await originalFetch(url)
    assert.equal(anonymous.status, 401)

    const token = signToken(key, baseClaims(key, { preferred_username: 'Native Person', groups: ['pro'], discord_subjects: ['123', 'bad'] }))
    const signedIn = await originalFetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Selected-Athlete-Pk': 'selected-athlete',
        'X-Person-Pk': 'victim',
        Cookie: 'session=stolen',
      },
    })
    const body = await signedIn.json()
    assert.deepEqual(body, { person: 'person-native', athlete: 'selected-athlete', identity: 'subject-1', issuer: CANONICAL_ISSUER, scope: 'person-native' })

    assert.equal(resolveCalls.length, 1)
    assert.equal(resolveCalls[0].url, 'http://pl-profile:8000/operations/identity_resolve')
    assert.equal(resolveCalls[0].headers.get('X-Person-Pk'), '')
    const payload = await resolveCalls[0].json()
    assert.equal(payload.issuer, CANONICAL_ISSUER)
    assert.equal(payload.sub, 'subject-1')
    assert.deepEqual(payload.discord_subjects, ['123'])
    assert.equal(payload.ai_access, true)

    const forged = await originalFetch(url, { headers: { Authorization: 'Bearer forged', 'X-Person-Pk': 'victim' } })
    assert.equal(forged.status, 401)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    globalThis.fetch = originalFetch
    restoreJwks()
  }
})