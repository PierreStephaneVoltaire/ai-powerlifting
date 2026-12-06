import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function UnitConverterScreen() {
  return (
    <AccessGate path="/tools/converter">
      <GatedPlaceholder />
    </AccessGate>
  )
}