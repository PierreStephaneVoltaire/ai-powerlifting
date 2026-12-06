import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuthRequest, useAutoDiscovery, exchangeCodeAsync, revokeAsync, TokenTypeHint } from 'expo-auth-session'
import { apiOrigin } from '@/api/env'
import { authClientId, authScopes, issuerUrl, redirectUri } from './oidc'
import {
  clearTokens,
  getAccessToken,
  loadRefreshToken,
  refreshAccessToken,
  setAccessToken,
  storeRefreshToken,
} from './token-store'
import { nativeFetch } from './client'

export type SessionStatus = 'restoring' | 'signed-out' | 'signed-in'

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
  signIn: () => Promise<void>
  signUp: () => Promise<void>
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionState | null>(null)

interface PendingAuth {
  resolve: (user: SessionUser | null) => void
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('restoring')
  const [user, setUser] = useState<SessionUser | null>(null)
  const discovery = useAutoDiscovery(issuerUrl)
  const pending = useRef<PendingAuth | null>(null)

  const [request, response, promptAsync] = useAuthRequest(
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

  useEffect(() => {
    if (!response) return
    const waiter = pending.current
    if (response.type !== 'success') {
      pending.current = null
      waiter?.resolve(null)
      return
    }
    if (!request) return
    const params = response.params as Record<string, unknown>
    const code = typeof params.code === 'string' ? params.code : null
    if (!code) {
      pending.current = null
      waiter?.resolve(null)
      return
    }
    ;(async () => {
      try {
        const tokenResponse = await exchangeCodeAsync(
          { clientId: authClientId, code, redirectUri, scopes: authScopes, extraParams: { code_verifier: request.codeVerifier ?? '' } },
          { tokenEndpoint: discovery?.tokenEndpoint ?? '' },
        )
        setAccessToken(tokenResponse.accessToken)
        if (tokenResponse.refreshToken) await storeRefreshToken(tokenResponse.refreshToken)
        const hydrated = await hydrate()
        setUser(hydrated)
        setStatus(hydrated ? 'signed-in' : 'signed-out')
        waiter?.resolve(hydrated)
      } catch {
        await clearTokens()
        setStatus('signed-out')
        waiter?.resolve(null)
      } finally {
        pending.current = null
      }
    })()
  }, [response, request, discovery])

  const signIn = useCallback(async () => {
    if (!request) throw new Error('OIDC discovery is not ready')
    const result = await new Promise<SessionUser | null>((resolve) => {
      pending.current = { resolve }
      void promptAsync()
    })
    if (result) {
      setUser(result)
      setStatus('signed-in')
    }
  }, [request, promptAsync])

  const signUp = useCallback(async () => {
    const url = `${apiOrigin}/api/auth/signup`
    const { openBrowserAsync } = await import('expo-web-browser')
    await openBrowserAsync(url)
  }, [])

  const signOut = useCallback(async () => {
    try {
      const refreshToken = await loadRefreshToken()
      const access = getAccessToken()
      if (discovery?.revocationEndpoint && (refreshToken || access)) {
        await revokeAsync(
          { clientId: authClientId, token: refreshToken || access || '', tokenTypeHint: refreshToken ? TokenTypeHint.RefreshToken : TokenTypeHint.AccessToken },
          { revocationEndpoint: discovery.revocationEndpoint },
        )
      }
    } catch {
      // revocation is best-effort; local cleanup still proceeds
    }
    await clearTokens()
    setUser(null)
    setStatus('signed-out')
  }, [discovery])

  const value = useMemo<SessionState>(
    () => ({ status, user, signIn, signUp, signOut }),
    [status, user, signIn, signUp, signOut],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionState {
  const context = useContext(SessionContext)
  if (!context) throw new Error('useSession must be used within SessionProvider')
  return context
}