import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function ToolsScreen() {
  return (
    <AccessGate path="/tools">
      <GatedPlaceholder />
    </AccessGate>
  )
}