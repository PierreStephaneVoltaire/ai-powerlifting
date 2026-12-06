import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DashboardScreen() {
  return (
    <AccessGate path="/dashboard">
      <GatedPlaceholder />
    </AccessGate>
  )
}