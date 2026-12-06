import { AccessGate } from '@/components/access-gate'
import { VideosView } from '@/domains/videos'

export default function VideosScreen() {
  return (
    <AccessGate path="/videos">
      <VideosView />
    </AccessGate>
  )
}
