import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function LogScreen() {
  return (
    <AccessGate path="/log">
      <GatedPlaceholder />
    </AccessGate>
  )
}