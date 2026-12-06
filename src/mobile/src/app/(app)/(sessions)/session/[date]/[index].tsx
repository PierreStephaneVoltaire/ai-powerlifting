import { AccessGate } from '@/components/access-gate'
import { EntryGate } from '@/domains/entry/entry-gate'
import { SessionDetailView } from '@/domains/sessions/session-detail-view'

export default function SessionDetailIndexScreen() {
  return (
    <AccessGate path="/session/[date]/[index]">
      <EntryGate>
        <SessionDetailView />
      </EntryGate>
    </AccessGate>
  )
}