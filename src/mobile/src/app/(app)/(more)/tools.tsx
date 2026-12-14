import { AccessGate } from '@/components/access-gate'
import { ToolsView } from '@/domains/tools/tools-view'

export default function ToolsScreen() {
  return (
    <AccessGate path="/tools">
      <ToolsView />
    </AccessGate>
  )
}
