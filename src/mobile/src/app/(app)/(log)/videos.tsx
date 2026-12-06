import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function VideosScreen() {
  return (
    <AccessGate path="/videos">
      <GatedPlaceholder />
    </AccessGate>
  )
}