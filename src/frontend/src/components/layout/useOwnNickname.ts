import { useEffect, useState } from 'react'
import { getSettings } from '@/api/settings'
import { useAuth } from '@/auth/AuthProvider'

export function useOwnNickname(): string | null {
  const { user } = useAuth()
  const [nickname, setNickname] = useState<string | null>(null)

  useEffect(() => {
    if (!user) {
      setNickname(null)
      return
    }
    let active = true
    void getSettings()
      .then((settings) => {
        if (active) setNickname(settings.nickname?.trim() || null)
      })
      .catch(() => {
        if (active) setNickname(null)
      })
    return () => {
      active = false
    }
  }, [user])

  return nickname
}
