import { AccessGate } from '@/components/access-gate'
import { AttemptsToolView } from '@/domains/tools/attempts-tool-view'

export default function AttemptSelectorScreen() {
  return (
    <AccessGate path="/tools/attempts">
      <AttemptsToolView />
    </AccessGate>
  )
}
