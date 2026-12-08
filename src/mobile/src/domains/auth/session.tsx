import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuthRequest, useAutoDiscovery } from 'expo-auth-session'
import * as WebBrowser from 'expo-web-browser'
import { apiOrigin } from '@/api/env'
import {
  authClientId,
  authScopes,
  exchangeAuthorizationCode,
  issuerUrl,
  redirectUri,
  revokeOidcToken,
} from './oidc'
import {
  clearTokens,
  getAccessToken,
  loadRefreshToken,
  refreshAccessToken,
  setAccessToken,
  storeRefreshToken,
} from './token-store'
import { nativeFetch } from './client'

WebBrowser.maybeCompleteAuthSession()

export type SessionStatus = 'restoring' | 'signed-out' | 'signed-in'

export type SignInOutcome = 'signed-in' | 'cancelled'

export interface SessionUser {
  person_pk: string
  permissions: string[]
}

interface MeResponse {
  person_pk?: string | null
  access?: { permissions?: string[] }
  user?: { sub?: string } | null
}

async function hydrate(): Promise<SessionUser | null> {
  const me = await nativeFetch<MeResponse>('/auth/me')
  if (!me || me.person_pk == null) return null
  return { person_pk: me.person_pk, permissions: me.access?.permissions ?? [] }
}

export interface SessionState {
  status: SessionStatus
  user: SessionUser | null
  signingIn: boolean
  signIn: () => Promise<SignInOutcome>
  signUp: () => Promise<void>
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionState | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('restoring')
  const [user, setUser] = useState<SessionUser | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const discovery = useAutoDiscovery(issuerUrl)
  const authInFlightRef = useRef(false)

  const [request, , promptAsync] = useAuthRequest(
    {
      clientId: authClientId,
      redirectUri,
      scopes: authScopes,
      usePKCE: true,
    },
    discovery,
  )

  useEffect(() => {
    let active = true
    ;(async () => {
      const refreshToken = await loadRefreshToken()
      if (!refreshToken) {
        if (active) setStatus('signed-out')
        return
      }
      try {
        const refreshed = await refreshAccessToken()
        setAccessToken(refreshed.accessToken)
        const restored = await hydrate()
        if (!active) return
        if (restored) {
          setUser(restored)
          setStatus('signed-in')
        } else {
          await clearTokens()
          setStatus('signed-out')
        }
      } catch {
        await clearTokens()
        if (active) setStatus('signed-out')
      }
    })()
    return () => { active = false }
  }, [])

  const signIn = useCallback(async (): Promise<SignInOutcome> => {
    if (authInFlightRef.current) return 'cancelled'
    if (!request || !discovery?.tokenEndpoint) {
      throw new Error('Authentication service is still initializing. Please try again.')
    }
    authInFlightRef.current = true
    setSigningIn(true)
    try {
      const authResult = await promptAsync()
      if (authResult.type === 'cancel' || authResult.type === 'dismiss' || authResult.type === 'locked') {
        return 'cancelled'
      }
      if (authResult.type === 'error') {
        const detail =
          authResult.error?.message ||
          (typeof authResult.params?.error_description === 'string' ? authResult.params.error_description : null) ||
          'Sign-in failed'
        throw new Error(detail)
      }
      if (authResult.type !== 'success') return 'cancelled'
      const code = typeof authResult.params?.code === 'string' ? authResult.params.code : null
      if (!code) throw new Error('Authorization response missing code')
      const tokens = await exchangeAuthorizationCode({
        tokenEndpoint: discovery.tokenEndpoint,
        code,
        codeVerifier: request.codeVerifier ?? '',
      })
      setAccessToken(tokens.accessToken)
      if (tokens.refreshToken) await storeRefreshToken(tokens.refreshToken)
      const hydrated = await hydrate()
      if (!hydrated) {
        await clearTokens()
        setStatus('signed-out')
        throw new Error('Could not verify your account session')
      }
      setUser(hydrated)
      setStatus('signed-in')
      return 'signed-in'
    } catch (error) {
      await clearTokens()
      setUser(null)
      setStatus('signed-out')
      throw error
    } finally {
      authInFlightRef.current = false
      setSigningIn(false)
    }
  }, [request, discovery, promptAsync])

  const signUp = useCallback(async () => {
    const url = `${apiOrigin}/api/auth/signup`
    await WebBrowser.openBrowserAsync(url)
  }, [])

  const signOut = useCallback(async () => {
    try {
      const refreshToken = await loadRefreshToken()
      const access = getAccessToken()
      if (discovery?.revocationEndpoint && (refreshToken || access)) {
        await revokeOidcToken({
          revocationEndpoint: discovery.revocationEndpoint,
          token: refreshToken || access || '',
          tokenTypeHint: refreshToken ? 'refresh_token' : 'access_token',
        })
      }
    } catch {
      void 0
    }
    await clearTokens()
    setUser(null)
    setStatus('signed-out')
  }, [discovery])

  const value = useMemo<SessionState>(
    () => ({ status, user, signingIn, signIn, signUp, signOut }),
    [status, user, signingIn, signIn, signUp, signOut],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionState {
  const context = useContext(SessionContext)
  if (!context) throw new Error('useSession must be used within SessionProvider')
  return context
}
