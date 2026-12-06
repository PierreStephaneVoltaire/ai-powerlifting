import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Linking } from 'react-native'
import { apiOrigin } from '@/api/env'

export type SessionStatus = 'restoring' | 'signed-out' | 'signed-in'

export interface SessionUser {
  person_pk: string
  permissions: string[]
}

export interface SessionAdapter {
  restore(): Promise<SessionUser | null>
  signIn(): Promise<SessionUser | null>
  signUp(): Promise<SessionUser | null>
  signOut(): Promise<void>
}

export const browserHandoffAdapter: SessionAdapter = {
  async restore() {
    return null
  },
  async signIn() {
    await Linking.openURL(`${apiOrigin}/oauth2/start?rd=%2F`)
    return null
  },
  async signUp() {
    await Linking.openURL(`${apiOrigin}/api/auth/signup`)
    return null
  },
  async signOut() {},
}

export interface SessionState {
  status: SessionStatus
  user: SessionUser | null
  signIn: () => Promise<void>
  signUp: () => Promise<void>
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionState | null>(null)

export function SessionProvider({
  adapter = browserHandoffAdapter,
  children,
}: {
  adapter?: SessionAdapter
  children: ReactNode
}) {
  const [status, setStatus] = useState<SessionStatus>('restoring')
  const [user, setUser] = useState<SessionUser | null>(null)

  useEffect(() => {
    let active = true
    adapter
      .restore()
      .then(restored => {
        if (!active) return
        setUser(restored)
        setStatus(restored ? 'signed-in' : 'signed-out')
      })
      .catch(() => {
        if (!active) return
        setUser(null)
        setStatus('signed-out')
      })
    return () => {
      active = false
    }
  }, [adapter])

  const signIn = useCallback(async () => {
    const result = await adapter.signIn()
    if (result) {
      setUser(result)
      setStatus('signed-in')
    }
  }, [adapter])

  const signUp = useCallback(async () => {
    const result = await adapter.signUp()
    if (result) {
      setUser(result)
      setStatus('signed-in')
    }
  }, [adapter])

  const signOut = useCallback(async () => {
    await adapter.signOut()
    setUser(null)
    setStatus('signed-out')
  }, [adapter])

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