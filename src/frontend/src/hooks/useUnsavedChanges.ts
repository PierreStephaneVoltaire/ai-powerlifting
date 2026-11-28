import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import i18n from '@/i18n'

export function useUnsavedChanges(hasChanges: boolean) {
  const blocker = useBlocker(hasChanges)

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(i18n.t('confirm.unsavedLeave'))) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  useEffect(() => {
    if (!hasChanges) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasChanges])
}
