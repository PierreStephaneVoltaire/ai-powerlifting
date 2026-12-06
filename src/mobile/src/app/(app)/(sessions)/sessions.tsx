import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function SessionsScreen() {
  return (
    <AccessGate path="/sessions">
      <GatedPlaceholder />
    </AccessGate>
  )
}