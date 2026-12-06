import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DotsCalculatorScreen() {
  return (
    <AccessGate path="/tools/dots">
      <GatedPlaceholder />
    </AccessGate>
  )
}