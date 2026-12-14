import { AccessGate } from '@/components/access-gate'
import { SettingsAccountView } from '@/domains/settings'

export default function SettingsAccountScreen() {
  return (
    <AccessGate path="/settings">
      <SettingsAccountView />
    </AccessGate>
  )
}
