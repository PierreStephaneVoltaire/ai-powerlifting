import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function SessionsScreen() {
  return (
    <AccessGate path="/sessions">
      <GatedPlaceholder />
    </AccessGate>
  )
}