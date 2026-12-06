import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function PlateCalculatorScreen() {
  return (
    <AccessGate path="/tools/plate">
      <GatedPlaceholder />
    </AccessGate>
  )
}