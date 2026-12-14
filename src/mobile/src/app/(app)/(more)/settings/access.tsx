import { AccessGate } from '@/components/access-gate'
import { SettingsAccessView } from '@/domains/settings'

export default function SettingsAccessScreen() {
  return (
    <AccessGate path="/settings">
      <SettingsAccessView />
    </AccessGate>
  )
}
