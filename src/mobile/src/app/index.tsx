import { Redirect } from 'expo-router'
import { LandingView } from '@/features/landing/landing-view'
import { useSession } from '@/session/session'

export default function Index() {
  const { status } = useSession()
  if (status === 'signed-in') return <Redirect href="/dashboard" />
  return <LandingView />
}