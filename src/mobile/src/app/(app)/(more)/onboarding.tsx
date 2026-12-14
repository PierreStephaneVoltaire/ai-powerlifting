import { SignInPrompt } from '@/components/sign-in-prompt'
import { useSession } from '@/domains/auth/session'
import { EntryGate } from '@/domains/entry/entry-gate'
import { OnboardingStatusView } from '@/domains/entry/onboarding-status-view'

export default function OnboardingScreen() {
  const { status } = useSession()

  if (status !== 'signed-in') return <SignInPrompt />

  return (
    <EntryGate allowIncompleteOnboarding>
      <OnboardingStatusView />
    </EntryGate>
  )
}