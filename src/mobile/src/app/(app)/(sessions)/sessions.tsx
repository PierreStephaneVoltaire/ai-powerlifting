import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function SessionsScreen() {
  return (
    <AccessGate path="/sessions">
      <GatedPlaceholder />
    </AccessGate>
  )
}