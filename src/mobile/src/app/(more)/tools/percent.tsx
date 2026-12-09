import { AccessGate } from '@/components/access-gate'
import { PercentToolView } from '@/domains/tools/percent-tool-view'

export default function PercentTableScreen() {
  return (
    <AccessGate path="/tools/percent">
      <PercentToolView />
    </AccessGate>
  )
}
