import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function LogScreen() {
  return (
    <AccessGate path="/log">
      <GatedPlaceholder />
    </AccessGate>
  )
}