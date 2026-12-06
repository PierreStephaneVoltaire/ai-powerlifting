import { AccessGate } from '@/components/access-gate'
import { AssistantView } from '@/domains/assistant'

export default function AssistantScreen() {
  return (
    <AccessGate path="/assistant">
      <AssistantView />
    </AccessGate>
  )
}
