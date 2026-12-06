import { AccessNotice } from '@/components/access-notice'
import { GateButton } from '@/components/gate-button'
import { t } from '@/i18n/strings'
import { useSession } from '@/domains/auth/session'

export interface SignInPromptProps {
  testID?: string
}

export function SignInPrompt({ testID = 'sign-in-prompt' }: SignInPromptProps) {
  const { signIn } = useSession()

  return (
    <AccessNotice
      title={t('accessGate.title')}
      message={t('accessGate.message')}
      testID={testID}
    >
      <GateButton
        label={t('nav.signIn')}
        prominent
        testID="sign-in-prompt-sign-in"
        onPress={() => {
          void signIn()
        }}
      />
    </AccessNotice>
  )
}