import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function RosterScreen() {
  return (
    <AccessGate path="/roster">
      <GatedPlaceholder />
    </AccessGate>
  )
}