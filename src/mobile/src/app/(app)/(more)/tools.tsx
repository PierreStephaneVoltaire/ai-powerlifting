import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function ToolsScreen() {
  return (
    <AccessGate path="/tools">
      <GatedPlaceholder />
    </AccessGate>
  )
}