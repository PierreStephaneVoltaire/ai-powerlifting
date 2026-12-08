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

export interface OidcTokenResult {
  accessToken: string
  refreshToken: string | null
  tokenType: string
  expiresIn: number | null
}

interface RawTokenResponse {
  access_token?: unknown
  refresh_token?: unknown
  token_type?: unknown
  expires_in?: unknown
  error?: unknown
  error_description?: unknown
}

async function postForm(endpoint: string, params: Record<string, string>): Promise<Response> {
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(params).toString(),
  })
}

async function parseTokenResponse(response: Response): Promise<OidcTokenResult> {
  const text = await response.text()
  let payload: RawTokenResponse = {}
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (parsed && typeof parsed === 'object') payload = parsed as RawTokenResponse
    } catch {
      payload = {}
    }
  }
  if (!response.ok) {
    const detail =
      (typeof payload.error_description === 'string' && payload.error_description) ||
      (typeof payload.error === 'string' && payload.error) ||
      `HTTP ${response.status}`
    throw new Error(`Token request failed: ${detail}`)
  }
  if (typeof payload.access_token !== 'string' || !payload.access_token) {
    throw new Error('Token response missing access_token')
  }
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === 'string' && payload.refresh_token ? payload.refresh_token : null,
    tokenType: typeof payload.token_type === 'string' ? payload.token_type : 'Bearer',
    expiresIn: typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) ? payload.expires_in : null,
  }
}

export async function exchangeAuthorizationCode(input: {
  tokenEndpoint: string
  code: string
  codeVerifier: string
}): Promise<OidcTokenResult> {
  if (!input.tokenEndpoint) throw new Error('OIDC token endpoint is missing')
  const response = await postForm(input.tokenEndpoint, {
    grant_type: 'authorization_code',
    client_id: authClientId,
    code: input.code,
    redirect_uri: redirectUri,
    code_verifier: input.codeVerifier,
    scope: authScopes.join(' '),
  })
  return parseTokenResponse(response)
}

export async function refreshOidcToken(input: {
  tokenEndpoint: string
  refreshToken: string
}): Promise<OidcTokenResult> {
  if (!input.tokenEndpoint) throw new Error('OIDC token endpoint is missing')
  const response = await postForm(input.tokenEndpoint, {
    grant_type: 'refresh_token',
    client_id: authClientId,
    refresh_token: input.refreshToken,
    scope: authScopes.join(' '),
  })
  return parseTokenResponse(response)
}

export async function revokeOidcToken(input: {
  revocationEndpoint: string
  token: string
  tokenTypeHint: 'refresh_token' | 'access_token'
}): Promise<void> {
  if (!input.revocationEndpoint) return
  await postForm(input.revocationEndpoint, {
    client_id: authClientId,
    token: input.token,
    token_type_hint: input.tokenTypeHint,
  })
}
