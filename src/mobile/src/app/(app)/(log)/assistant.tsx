import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function AssistantScreen() {
  return (
    <AccessGate path="/assistant">
      <GatedPlaceholder />
    </AccessGate>
  )
}