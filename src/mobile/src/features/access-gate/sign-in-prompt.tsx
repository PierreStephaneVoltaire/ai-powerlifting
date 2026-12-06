import { AccessNotice } from '@/features/access-gate/access-notice'
import { GateButton } from '@/features/access-gate/gate-button'
import { t } from '@/i18n/strings'
import { useSession } from '@/session/session'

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