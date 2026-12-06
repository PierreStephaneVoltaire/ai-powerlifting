import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function PlateCalculatorScreen() {
  return (
    <AccessGate path="/tools/plate">
      <GatedPlaceholder />
    </AccessGate>
  )
}