import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function RosterScreen() {
  return (
    <AccessGate path="/roster">
      <GatedPlaceholder />
    </AccessGate>
  )
}