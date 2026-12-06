import { createPublicKey, createVerify, type JsonWebKey, type KeyObject } from 'crypto'

interface JwkSet {
  keys?: JsonWebKey[]
}

interface CachedJwks {
  keys: Map<string, KeyObject>
  expires: number
}

const REFRESH_MARGIN_MS = 30_000
const DEFAULT_TTL_MS = 10 * 60_000
const MIN_TTL_MS = 60_000

let cache: CachedJwks | null = null
let inFlight: Promise<Map<string, KeyObject>> | null = null

function decodeBase64Url(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

function jwkFingerprint(jwk: JsonWebKey): string {
  return [jwk.kty, jwk.n ?? '', jwk.e ?? '', jwk.crv ?? '', jwk.x ?? '', jwk.y ?? ''].join('|')
}

function toKeyObject(jwk: JsonWebKey): KeyObject {
  return createPublicKey({ key: jwk, format: 'jwk' })
}

function parseCacheControlMaxAge(header: string | null): number | null {
  if (!header) return null
  const match = /max-age=(\d+)/i.exec(header)
  if (!match) return null
  const seconds = Number(match[1])
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
}

async function fetchJwks(url: string): Promise<Map<string, KeyObject>> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`JWKS endpoint returned ${response.status}`)
  const body = (await response.json()) as JwkSet
  if (!Array.isArray(body.keys)) throw new Error('JWKS response has no keys array')
  const keys = new Map<string, KeyObject>()
  for (const jwk of body.keys) {
    if (!jwk || typeof jwk !== 'object') continue
    if (jwk.use && jwk.use !== 'sig') continue
    if (jwk.kty !== 'RSA' && jwk.kty !== 'EC') continue
    try {
      keys.set(jwk.kid ? String(jwk.kid) : jwkFingerprint(jwk), toKeyObject(jwk))
    } catch {
      continue
    }
  }
  if (keys.size === 0) throw new Error('JWKS response contained no usable signing keys')
  const cacheControl = response.headers.get('cache-control')
  const ttl = parseCacheControlMaxAge(cacheControl) ?? DEFAULT_TTL_MS
  cache = { keys, expires: Date.now() + Math.max(ttl, MIN_TTL_MS) }
  return keys
}

async function loadKeys(force = false): Promise<Map<string, KeyObject>> {
  if (!force && cache && cache.expires - REFRESH_MARGIN_MS > Date.now()) return cache.keys
  if (inFlight) return inFlight
  inFlight = fetchJwks(process.env.NATIVE_AUTHENTIK_JWKS_URL || '')
    .catch((error) => {
      if (cache && cache.expires > Date.now()) return cache.keys
      throw error
    })
    .finally(() => { inFlight = null })
  return inFlight
}

export function decodeJwtSegments(token: string): { header: Record<string, unknown>; claims: Record<string, unknown>; signingInput: string; signature: Buffer } {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Malformed token')
  const [headerB64, payloadB64, signatureB64] = parts
  let header: unknown
  let claims: unknown
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'))
    claims = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'))
  } catch {
    throw new Error('Malformed token segments')
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new Error('Malformed token header')
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) throw new Error('Malformed token claims')
  return {
    header: header as Record<string, unknown>,
    claims: claims as Record<string, unknown>,
    signingInput: `${headerB64}.${payloadB64}`,
    signature: decodeBase64Url(signatureB64),
  }
}

const ALGORITHMS: Record<string, string> = {
  RS256: 'RSA-SHA256',
  RS384: 'RSA-SHA384',
  RS512: 'RSA-SHA512',
  ES256: 'sha256',
  ES384: 'sha384',
  ES512: 'sha512',
}

const EC_ALGORITHMS = new Set(['ES256', 'ES384', 'ES512'])

export async function verifyJwtSignature(token: string): Promise<Record<string, unknown>> {
  const { header, claims, signingInput, signature } = decodeJwtSegments(token)
  const alg = typeof header.alg === 'string' ? header.alg : ''
  const hashAlgorithm = ALGORITHMS[alg]
  if (!hashAlgorithm) throw new Error(`Unsupported token algorithm: ${alg || 'none'}`)
  if (header.typ && String(header.typ).toLowerCase() !== 'jwt' && String(header.typ).toLowerCase() !== 'at+jwt') {
    throw new Error(`Unsupported token type: ${header.typ}`)
  }
  const keys = await loadKeys()
  const kid = typeof header.kid === 'string' ? header.kid : undefined
  let key = kid ? keys.get(kid) : undefined
  if (!key && kid) {
    const refreshed = await loadKeys(true)
    key = refreshed.get(kid)
  }
  if (!key) throw new Error('No matching signing key for token')
  const verifier = createVerify(hashAlgorithm)
  verifier.update(signingInput)
  const verified = EC_ALGORITHMS.has(alg)
    ? verifier.verify({ key, dsaEncoding: 'ieee-p1363' }, signature)
    : verifier.verify(key, signature)
  if (!verified) throw new Error('Token signature verification failed')
  return claims
}

export function resetJwksCache(): void {
  cache = null
  inFlight = null
}