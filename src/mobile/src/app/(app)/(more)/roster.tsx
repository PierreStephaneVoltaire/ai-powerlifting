import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function RosterScreen() {
  return (
    <AccessGate path="/roster">
      <GatedPlaceholder />
    </AccessGate>
  )
}