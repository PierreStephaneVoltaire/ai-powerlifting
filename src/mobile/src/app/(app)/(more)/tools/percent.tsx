import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function PercentTableScreen() {
  return (
    <AccessGate path="/tools/percent">
      <GatedPlaceholder />
    </AccessGate>
  )
}