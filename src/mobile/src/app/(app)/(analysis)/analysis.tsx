import { AccessGate } from '@/components/access-gate'
import { AnalysisView } from '@/domains/analysis'

export default function AnalysisScreen() {
  return (
    <AccessGate path="/analysis">
      <AnalysisView />
    </AccessGate>
  )
}
