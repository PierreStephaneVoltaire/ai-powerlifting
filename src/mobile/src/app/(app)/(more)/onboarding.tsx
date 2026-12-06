import { SignInPrompt } from '@/components/sign-in-prompt'
import { GatedPlaceholder } from '@/components/gated-placeholder'
import { useSession } from '@/domains/auth/session'

export default function OnboardingScreen() {
  const { status } = useSession()

  if (status !== 'signed-in') return <SignInPrompt />

  return <GatedPlaceholder />
}