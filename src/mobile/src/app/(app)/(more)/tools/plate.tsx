import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function PlateCalculatorScreen() {
  return (
    <AccessGate path="/tools/plate">
      <GatedPlaceholder />
    </AccessGate>
  )
}