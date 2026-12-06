import { SignInPrompt } from '@/views/sign-in-prompt'
import { GatedPlaceholder } from '@/views/gated-placeholder'
import { useSession } from '@/domains/auth/session'

export default function OnboardingScreen() {
  const { status } = useSession()

  if (status !== 'signed-in') return <SignInPrompt />

  return <GatedPlaceholder />
}