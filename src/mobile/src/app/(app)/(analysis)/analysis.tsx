import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function AnalysisScreen() {
  return (
    <AccessGate path="/analysis">
      <GatedPlaceholder />
    </AccessGate>
  )
}