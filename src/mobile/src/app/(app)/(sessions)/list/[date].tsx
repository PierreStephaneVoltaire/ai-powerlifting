import { AccessGate } from '@/components/access-gate'
import { EntryGate } from '@/domains/entry/entry-gate'
import { SessionDetailView } from '@/domains/sessions/session-detail-view'

export default function ListSessionDetailScreen() {
  return (
    <AccessGate path="/list/[date]">
      <EntryGate>
        <SessionDetailView />
      </EntryGate>
    </AccessGate>
  )
}