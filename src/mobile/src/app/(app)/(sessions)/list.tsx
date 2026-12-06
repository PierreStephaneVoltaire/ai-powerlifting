import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function SessionListScreen() {
  return (
    <AccessGate path="/list">
      <GatedPlaceholder />
    </AccessGate>
  )
}