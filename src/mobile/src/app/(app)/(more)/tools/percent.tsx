import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function PercentTableScreen() {
  return (
    <AccessGate path="/tools/percent">
      <GatedPlaceholder />
    </AccessGate>
  )
}