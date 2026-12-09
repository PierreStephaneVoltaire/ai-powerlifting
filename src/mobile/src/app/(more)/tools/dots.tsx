import { AccessGate } from '@/components/access-gate'
import { DotsToolView } from '@/domains/tools/dots-tool-view'

export default function DotsCalculatorScreen() {
  return (
    <AccessGate path="/tools/dots">
      <DotsToolView />
    </AccessGate>
  )
}
