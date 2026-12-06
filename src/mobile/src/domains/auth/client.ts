import { apiOrigin } from '@/api/env'
import { ApiError } from '@/api/http'
import { getAccessToken, refreshAccessToken, clearTokens } from './token-store'
import { getSelectedAthlete } from '@/domains/entry/selection'

const NATIVE_API_PREFIX = '/mobile-api'

function nativeUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${apiOrigin}${NATIVE_API_PREFIX}${normalized}`
}

async function performFetch(path: string, init: RequestInit, accessToken: string | null): Promise<Response> {
  const headers = new Headers(init.headers)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  if (!headers.has('X-Selected-Athlete-Pk')) {
    const selected = getSelectedAthlete()
    if (selected) headers.set('X-Selected-Athlete-Pk', selected)
  }
  return fetch(nativeUrl(path), { ...init, headers })
}

async function readError(response: Response): Promise<never> {
  let code = `http_${response.status}`
  let message = response.statusText || 'Request failed'
  try {
    const body = (await response.json()) as { code?: string; error?: string }
    if (body.code) code = body.code
    if (body.error) message = body.error
  } catch {
    // non-JSON error body; keep defaults
  }
  throw new ApiError(response.status, code, message)
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export async function nativeFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  let accessToken = getAccessToken()
  let response = await performFetch(path, init, accessToken)
  if (response.status === 401 && accessToken && SAFE_METHODS.has(method)) {
    try {
      const refreshed = await refreshAccessToken()
      accessToken = refreshed.accessToken
      response = await performFetch(path, init, accessToken)
    } catch {
      await clearTokens()
      await readError(response)
    }
  }
  if (!response.ok) await readError(response)
  const text = await response.text()
  if (!text) return undefined as T
  let envelope: { data?: T } | T | undefined
  try {
    envelope = JSON.parse(text) as { data?: T } | T
  } catch {
    envelope = undefined
  }
  if (envelope && typeof envelope === 'object' && 'data' in (envelope as Record<string, unknown>)) {
    return (envelope as { data?: T }).data as T
  }
  return envelope as T
}

export function nativeApiUrl(path: string): string {
  return nativeUrl(path)
}