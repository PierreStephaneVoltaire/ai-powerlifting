import { makeRedirectUri } from 'expo-auth-session'

const DEFAULT_AUTH_ORIGIN = 'https://auth.nolift.training'
const DEFAULT_CLIENT_ID = 'nolift-mobile'
const REDIRECT_PATH = '/oauth2/callback'
const REDIRECT_SCHEME = 'training.nolift.mobile'

const ALLOWED_AUTH_HOSTS = new Set(['auth.nolift.training', 'localhost', '127.0.0.1'])

function validateAuthOrigin(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`EXPO_PUBLIC_AUTH_ORIGIN is not a valid URL: ${raw}`)
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error(`EXPO_PUBLIC_AUTH_ORIGIN must use https (http allowed only for localhost): ${raw}`)
  }
  if (!ALLOWED_AUTH_HOSTS.has(url.hostname)) {
    throw new Error(`EXPO_PUBLIC_AUTH_ORIGIN host is not allowlisted: ${url.hostname}`)
  }
  return url.origin
}

export const authOrigin: string = validateAuthOrigin(process.env.EXPO_PUBLIC_AUTH_ORIGIN || DEFAULT_AUTH_ORIGIN)

export const authClientId: string = process.env.EXPO_PUBLIC_AUTH_CLIENT_ID || DEFAULT_CLIENT_ID

export const authScopes: string[] = ['openid', 'email', 'profile', 'offline_access', 'groups', 'roles', 'powerlifting_identity']

export const issuerUrl: string = `${authOrigin}/application/o/${authClientId}`

export const discoveryUrl: string = `${issuerUrl}/.well-known/openid-configuration`

export const redirectUri: string = makeRedirectUri({
  native: `${REDIRECT_SCHEME}:${REDIRECT_PATH}`,
  scheme: REDIRECT_SCHEME,
  path: REDIRECT_PATH,
})