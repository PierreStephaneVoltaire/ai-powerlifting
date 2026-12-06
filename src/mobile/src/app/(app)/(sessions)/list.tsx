import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function SessionListScreen() {
  return (
    <AccessGate path="/list">
      <GatedPlaceholder />
    </AccessGate>
  )
}