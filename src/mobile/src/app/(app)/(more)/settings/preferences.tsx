import { AccessGate } from '@/components/access-gate'
import { SettingsPreferencesView } from '@/domains/settings'

export default function SettingsPreferencesScreen() {
  return (
    <AccessGate path="/settings">
      <SettingsPreferencesView />
    </AccessGate>
  )
}
