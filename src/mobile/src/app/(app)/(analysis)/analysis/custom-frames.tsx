import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function CustomFramesScreen() {
  return (
    <AccessGate path="/analysis/custom-frames">
      <GatedPlaceholder />
    </AccessGate>
  )
}