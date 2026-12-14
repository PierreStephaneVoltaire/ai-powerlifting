import { AccessGate } from '@/components/access-gate'
import { SettingsProfileView } from '@/domains/settings'

export default function SettingsProfileScreen() {
  return (
    <AccessGate path="/settings">
      <SettingsProfileView />
    </AccessGate>
  )
}
