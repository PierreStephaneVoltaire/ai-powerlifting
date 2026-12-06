import { type ReactNode } from 'react'
import { router, usePathname } from 'expo-router'
import { routePermission } from '@powerlifting/types'
import { AccessNotice } from '@/components/access-notice'
import { GateButton } from '@/components/gate-button'
import { t } from '@/i18n/strings'
import { useSession } from '@/domains/auth'
import { useEntry } from '@/domains/entry'

export interface AccessGateProps {
  path?: string
  children?: ReactNode
}

export function AccessGate({ path, children }: AccessGateProps) {
  const { status, user, signIn } = useSession()
  const { access } = useEntry()
  const pathname = usePathname()
  const target = path ?? pathname
  const permission = routePermission(target)
  const permissions = access?.permissions ?? user?.permissions ?? []
  const signedIn = status === 'signed-in'
  const authorized = signedIn && (permission === null || permissions.includes(permission))

  if (authorized) return <>{children}</>

  return (
    <AccessNotice
      title={t('accessGate.title')}
      message={t('accessGate.message')}
      testID="access-gate"
    >
      {signedIn ? null : (
        <GateButton
          label={t('nav.signIn')}
          prominent
          testID="access-gate-sign-in"
          onPress={() => {
            void signIn()
          }}
        />
      )}
      <GateButton
        label={t('accessGate.editOnboarding')}
        prominent={signedIn}
        testID="access-gate-edit-onboarding"
        onPress={() => router.push('/onboarding')}
      />
      <GateButton
        label={t('accessGate.searchProfiles')}
        testID="access-gate-search-profiles"
        onPress={() => router.push('/profiles')}
      />
    </AccessNotice>
  )
}