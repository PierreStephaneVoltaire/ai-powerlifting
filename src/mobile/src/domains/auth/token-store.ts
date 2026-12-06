import * as SecureStore from 'expo-secure-store'
import { refreshAsync, type TokenResponse } from 'expo-auth-session'
import { authClientId, authScopes, discoveryUrl } from './oidc'

const REFRESH_TOKEN_KEY = 'nolift-mobile.refresh-token'

let accessToken: string | null = null
let refreshPromise: Promise<TokenResponse> | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export async function storeRefreshToken(token: string | null): Promise<void> {
  if (token === null) {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY)
    return
  }
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token)
}

export async function loadRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY)
  } catch {
    return null
  }
}

async function discovery(): Promise<{ tokenEndpoint: string }> {
  const response = await fetch(discoveryUrl)
  if (!response.ok) throw new Error(`OIDC discovery failed: ${response.status}`)
  const document = (await response.json()) as { token_endpoint?: string }
  if (!document.token_endpoint) throw new Error('OIDC discovery missing token_endpoint')
  return { tokenEndpoint: document.token_endpoint }
}

export async function refreshAccessToken(): Promise<TokenResponse> {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    const refreshToken = await loadRefreshToken()
    if (!refreshToken) throw new Error('No refresh token available')
    const endpoints = await discovery()
    const response = await refreshAsync(
      { clientId: authClientId, refreshToken, scopes: authScopes },
      endpoints,
    )
    accessToken = response.accessToken
    if (response.refreshToken) await storeRefreshToken(response.refreshToken)
    return response
  })().finally(() => { refreshPromise = null })
  return refreshPromise
}

export async function clearTokens(): Promise<void> {
  accessToken = null
  refreshPromise = null
  await storeRefreshToken(null)
}