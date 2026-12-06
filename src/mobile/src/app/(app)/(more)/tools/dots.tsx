import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DotsCalculatorScreen() {
  return (
    <AccessGate path="/tools/dots">
      <GatedPlaceholder />
    </AccessGate>
  )
}