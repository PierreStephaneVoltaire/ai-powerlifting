import { ProfileSearchView } from '@/domains/profiles/profile-search-view'
import { useSession } from '@/domains/auth/session'

export default function ProfilesRoute() {
  const { status } = useSession()
  return <ProfileSearchView signedIn={status === 'signed-in'} />
}