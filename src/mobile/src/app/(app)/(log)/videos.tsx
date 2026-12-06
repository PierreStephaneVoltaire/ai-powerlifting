import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function VideosScreen() {
  return (
    <AccessGate path="/videos">
      <GatedPlaceholder />
    </AccessGate>
  )
}