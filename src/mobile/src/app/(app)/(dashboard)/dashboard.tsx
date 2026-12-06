import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DashboardScreen() {
  return (
    <AccessGate path="/dashboard">
      <GatedPlaceholder />
    </AccessGate>
  )
}