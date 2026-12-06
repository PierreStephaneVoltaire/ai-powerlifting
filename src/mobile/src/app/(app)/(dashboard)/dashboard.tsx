import { DashboardView } from '@/domains/dashboard/dashboard-view'
import { EntryGate } from '@/domains/entry'

export default function DashboardScreen() {
  return (
    <EntryGate>
      <DashboardView />
    </EntryGate>
  )
}
