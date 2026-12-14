import { AccessGate } from '@/components/access-gate'
import { SettingsView } from '@/domains/settings'

export default function SettingsScreen() {
  return (
    <AccessGate path="/settings">
      <SettingsView />
    </AccessGate>
  )
}
