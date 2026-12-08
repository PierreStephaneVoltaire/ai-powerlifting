import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { discoveryUrl, refreshOidcToken, type OidcTokenResult } from './oidc'

const REFRESH_TOKEN_KEY = 'nolift-mobile.refresh-token'

let accessToken: string | null = null
let refreshPromise: Promise<OidcTokenResult> | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export async function storeRefreshToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    const storage = globalThis.localStorage
    if (!storage) return
    if (token === null) storage.removeItem(REFRESH_TOKEN_KEY)
    else storage.setItem(REFRESH_TOKEN_KEY, token)
    return
  }
  if (token === null) {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY)
    return
  }
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token)
}

export async function loadRefreshToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(REFRESH_TOKEN_KEY) ?? null
    } catch {
      return null
    }
  }
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY)
  } catch {
    return null
  }
}

async function discoverTokenEndpoint(): Promise<string> {
  const response = await fetch(discoveryUrl)
  if (!response.ok) throw new Error(`OIDC discovery failed: ${response.status}`)
  const document = (await response.json()) as { token_endpoint?: string }
  if (!document.token_endpoint) throw new Error('OIDC discovery missing token_endpoint')
  return document.token_endpoint
}

export async function refreshAccessToken(): Promise<OidcTokenResult> {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    const refreshToken = await loadRefreshToken()
    if (!refreshToken) throw new Error('No refresh token available')
    const tokenEndpoint = await discoverTokenEndpoint()
    const response = await refreshOidcToken({ tokenEndpoint, refreshToken })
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
