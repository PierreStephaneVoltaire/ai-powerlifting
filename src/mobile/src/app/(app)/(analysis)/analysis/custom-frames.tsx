import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function CustomFramesScreen() {
  return (
    <AccessGate path="/analysis/custom-frames">
      <GatedPlaceholder />
    </AccessGate>
  )
}