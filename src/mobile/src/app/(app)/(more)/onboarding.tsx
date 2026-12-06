import { SignInPrompt } from '@/features/access-gate/sign-in-prompt'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'
import { useSession } from '@/session/session'

export default function OnboardingScreen() {
  const { status } = useSession()

  if (status !== 'signed-in') return <SignInPrompt />

  return <GatedPlaceholder />
}