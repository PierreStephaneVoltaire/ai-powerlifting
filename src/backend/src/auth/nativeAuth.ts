import type { Express, NextFunction, Request, Response } from 'express'
import { verifyJwtSignature } from './jwks'
import type { AuthIdentity } from './identity'
import { callOperationAs } from '../utils/operations'
import { normalizeSettings } from '../services/userSettings'
import { AppError } from '../middleware/errorHandler'

const DISCORD_SUBJECT = /^\d{1,32}$/

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

function audienceValues(claims: Record<string, unknown>): string[] {
  if (Array.isArray(claims.aud)) return claims.aud.map(String)
  if (typeof claims.aud === 'string') return [claims.aud]
  return []
}

function isIdToken(claims: Record<string, unknown>): boolean {
  if ('at_hash' in claims || 'c_hash' in claims) return true
  return !('scope' in claims)
}

function nativeIssuer(): string {
  return process.env.NATIVE_AUTHENTIK_ISSUER_URL || ''
}

function nativeClientId(): string {
  return process.env.NATIVE_AUTHENTIK_CLIENT_ID || ''
}

function requireConfig(): void {
  if (!nativeIssuer() || !nativeClientId()) throw new Error('Native Authentik OIDC is not configured')
}

export function buildNativeIdentity(claims: Record<string, unknown>): AuthIdentity {
  const sub = claims.sub
  if (typeof sub !== 'string' || !sub) throw new AppError('Invalid identity subject', 401, 'AUTH_REQUIRED')
  const fallback = `authentik_${sub}`
  const username = String(claims.preferred_username || fallback).toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32) || fallback
  return {
    issuer: process.env.AUTHENTIK_ISSUER_URL as string,
    provider: 'authentik',
    sub,
    username,
    display_name: String(claims.name || claims.preferred_username || username),
    avatar: typeof claims.picture === 'string' ? claims.picture : null,
    email: typeof claims.email === 'string' ? claims.email : null,
    groups: strings(claims.groups),
    expires_at: typeof claims.exp === 'number' && Number.isSafeInteger(claims.exp) ? claims.exp : 0,
    roles: strings(claims.roles),
    discord_subjects: strings(claims.discord_subjects).filter(value => DISCORD_SUBJECT.test(value)),
  }
}

export async function verifyNativeToken(token: string): Promise<AuthIdentity> {
  requireConfig()
  let claims: Record<string, unknown>
  try {
    claims = await verifyJwtSignature(token)
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('Invalid login token', 401, 'AUTH_REQUIRED')
  }
  if (claims.iss !== nativeIssuer()) throw new AppError('Login token is not for this application', 401, 'AUTH_REQUIRED')
  const audience = audienceValues(claims)
  const azp = typeof claims.azp === 'string' ? claims.azp : undefined
  if (!audience.includes(nativeClientId()) && azp !== nativeClientId()) {
    throw new AppError('Login token is not for this application', 401, 'AUTH_REQUIRED')
  }
  const now = Math.floor(Date.now() / 1000)
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= now) {
    throw new AppError('Login token has expired or no valid expiry', 401, 'AUTH_REQUIRED')
  }
  if (claims.nbf !== undefined) {
    if (typeof claims.nbf !== 'number' || !Number.isFinite(claims.nbf) || claims.nbf > now + 60) {
      throw new AppError('Login token is not yet valid', 401, 'AUTH_REQUIRED')
    }
  }
  if (isIdToken(claims)) throw new AppError('ID tokens are not accepted; present an access token', 401, 'AUTH_REQUIRED')
  return buildNativeIdentity(claims)
}

const SPOOFED_IDENTITY_HEADERS = ['cookie', 'x-person-pk', 'x-athlete-pk', 'x-pl-source-principal', 'x-internal-api-token', 'x-pl-principal'] as const

function stripInboundIdentity(req: Request, _res: Response, next: NextFunction): void {
  for (const header of SPOOFED_IDENTITY_HEADERS) {
    delete req.headers[header]
  }
  next()
}

export async function resolveNativeIdentity(identity: AuthIdentity): Promise<{ settings: ReturnType<typeof normalizeSettings>; user: Express.User }> {
  const result = await callOperationAs('identity_resolve', { issuer: identity.issuer, provider: identity.provider, sub: identity.sub, display_name: identity.display_name, avatar_url: identity.avatar, discord_subjects: identity.discord_subjects, ai_access: identity.groups.includes('pro'), ai_access_expires: identity.expires_at || 0 }, { athlete: '', person: '' }) as { settings?: Record<string, unknown> }
  if (typeof result?.settings?.pk !== 'string' || !result.settings.pk) throw new AppError('Identity resolution failed', 503, 'AUTH_CONTEXT_FAILED')
  const settings = normalizeSettings(result.settings)
  const user: Express.User = { identity, discord_id: '', username: settings.username, avatar: identity.avatar, actor_mapped_pk: settings.pk }
  return { settings, user }
}

export function configureNativeAuthentication(app: Express): void {
  requireConfig()
  app.use(stripInboundIdentity)
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authorization = req.get('Authorization')
      if (!authorization) return next(new AppError('Sign in required', 401, 'AUTH_REQUIRED'))
      const match = /^Bearer ([^\s]+)$/.exec(authorization)
      if (!match) return next(new AppError('Invalid login token', 401, 'AUTH_REQUIRED'))
      const identity = await verifyNativeToken(match[1])
      const { settings, user } = await resolveNativeIdentity(identity)
      req.settings = settings
      req.user = user
      next()
    } catch (error) {
      next(error)
    }
  })
}