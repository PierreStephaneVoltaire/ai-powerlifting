import { AccessGate } from '@/components/access-gate'
import { PlateToolView } from '@/domains/tools/plate-tool-view'

export default function PlateCalculatorScreen() {
  return (
    <AccessGate path="/tools/plate">
      <PlateToolView />
    </AccessGate>
  )
}
