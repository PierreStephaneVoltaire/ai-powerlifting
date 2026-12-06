import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function AnalysisScreen() {
  return (
    <AccessGate path="/analysis">
      <GatedPlaceholder />
    </AccessGate>
  )
}