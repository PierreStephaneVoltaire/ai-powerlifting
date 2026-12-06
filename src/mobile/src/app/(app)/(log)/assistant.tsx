import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function AssistantScreen() {
  return (
    <AccessGate path="/assistant">
      <GatedPlaceholder />
    </AccessGate>
  )
}