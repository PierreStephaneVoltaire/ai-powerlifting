import { Request, Response } from 'express'
import { deriveOnboardingStatus } from '../services/userSettings'
import { evaluateRbac } from '../auth/rbac'
import { AppError } from '../middleware/errorHandler'

export function buildSignUpUrl(issuerUrl = process.env.AUTHENTIK_ISSUER_URL, clientId = process.env.AUTHENTIK_CLIENT_ID): string {
  if (!issuerUrl || !clientId) throw new AppError('Authentik OIDC is not configured', 503, 'AUTH_UNAVAILABLE')
  let origin: string
  try {
    origin = new URL(issuerUrl).origin
  } catch {
    throw new AppError('Authentik OIDC is not configured', 503, 'AUTH_UNAVAILABLE')
  }
  const nextPath = `/application/launch/${encodeURIComponent(clientId)}/`
  return `${origin}/if/flow/nolift-enrollment/?next=${encodeURIComponent(nextPath)}`
}

export function signUp(_req: Request, res: Response): void {
  res.redirect(302, buildSignUpUrl())
}

export function listProviders(_req: Request, res: Response): void {
  res.json({ authentik: { enabled: true } })
}

export async function getMe(req: Request, res: Response): Promise<void> {
  const settings = req.settings
  const access = await evaluateRbac(req)
  res.json({
    user: req.user ? { ...req.user.identity, roles: settings?.roles || [], active_role: settings?.active_role || null, display_name: settings?.display_name || req.user.identity.display_name, avatar: settings?.avatar_url || req.user.identity.avatar, discord_id: req.user.discord_id } : null,
    person_pk: req.actor_mapped_pk || null, own_athlete_pk: settings?.mapped_pk || settings?.pk || null,
    mapped_pk: req.mapped_pk ?? 'operator', readOnly: req.readOnly ?? true,
    ranking_country: settings?.ranking_country ?? null, ranking_region: settings?.ranking_region ?? null, age_class: settings?.age_class ?? 'open',
    access,
    onboarding: settings ? deriveOnboardingStatus(settings) : null,
  })
}

export function logout(_req: Request, res: Response): void {
  res.json({ ok: true, redirect: '/oauth2/sign_out?rd=%2F' })
}
