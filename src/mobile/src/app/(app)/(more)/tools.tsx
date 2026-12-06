import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function ToolsScreen() {
  return (
    <AccessGate path="/tools">
      <GatedPlaceholder />
    </AccessGate>
  )
}