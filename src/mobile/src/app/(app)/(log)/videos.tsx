import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function VideosScreen() {
  return (
    <AccessGate path="/videos">
      <GatedPlaceholder />
    </AccessGate>
  )
}