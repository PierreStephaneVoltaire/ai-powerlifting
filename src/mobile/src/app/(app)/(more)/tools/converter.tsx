import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function UnitConverterScreen() {
  return (
    <AccessGate path="/tools/converter">
      <GatedPlaceholder />
    </AccessGate>
  )
}