import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function SettingsScreen() {
  return (
    <AccessGate path="/settings">
      <GatedPlaceholder />
    </AccessGate>
  )
}