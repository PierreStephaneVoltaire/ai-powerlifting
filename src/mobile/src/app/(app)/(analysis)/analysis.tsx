import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function AnalysisScreen() {
  return (
    <AccessGate path="/analysis">
      <GatedPlaceholder />
    </AccessGate>
  )
}