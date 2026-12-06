import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DotsCalculatorScreen() {
  return (
    <AccessGate path="/tools/dots">
      <GatedPlaceholder />
    </AccessGate>
  )
}