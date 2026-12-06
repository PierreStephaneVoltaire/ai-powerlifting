import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function SettingsScreen() {
  return (
    <AccessGate path="/settings">
      <GatedPlaceholder />
    </AccessGate>
  )
}