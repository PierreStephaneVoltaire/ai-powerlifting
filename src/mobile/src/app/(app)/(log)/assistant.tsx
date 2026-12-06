import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function AssistantScreen() {
  return (
    <AccessGate path="/assistant">
      <GatedPlaceholder />
    </AccessGate>
  )
}