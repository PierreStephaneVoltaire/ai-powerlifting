import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function SettingsScreen() {
  return (
    <AccessGate path="/settings">
      <GatedPlaceholder />
    </AccessGate>
  )
}