import { AccessGate } from '@/components/access-gate'
import { EntryGate } from '@/domains/entry/entry-gate'
import { SessionDetailView } from '@/domains/sessions/session-detail-view'

export default function SessionDetailScreen() {
  return (
    <AccessGate path="/session/[date]">
      <EntryGate>
        <SessionDetailView />
      </EntryGate>
    </AccessGate>
  )
}