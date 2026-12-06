import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DashboardScreen() {
  return (
    <AccessGate path="/dashboard">
      <GatedPlaceholder />
    </AccessGate>
  )
}