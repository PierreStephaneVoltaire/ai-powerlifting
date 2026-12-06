import { Redirect } from 'expo-router'
import { LandingView } from '@/domains/landing/landing-view'
import { useSession } from '@/domains/auth/session'

export default function Index() {
  const { status } = useSession()
  if (status === 'signed-in') return <Redirect href="/dashboard" />
  return <LandingView />
}