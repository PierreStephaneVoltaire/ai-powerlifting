import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function UnitConverterScreen() {
  return (
    <AccessGate path="/tools/converter">
      <GatedPlaceholder />
    </AccessGate>
  )
}