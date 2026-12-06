import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function CustomFramesScreen() {
  return (
    <AccessGate path="/analysis/custom-frames">
      <GatedPlaceholder />
    </AccessGate>
  )
}