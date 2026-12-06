import { ProfileSearchView } from '@/features/profiles/profile-search-view'
import { useSession } from '@/session/session'

export default function ProfilesRoute() {
  const { status } = useSession()
  return <ProfileSearchView signedIn={status === 'signed-in'} />
}