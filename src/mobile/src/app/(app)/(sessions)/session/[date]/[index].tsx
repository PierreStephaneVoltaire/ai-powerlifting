import { AccessGate } from '@/components/access-gate'
import { SessionDetailView } from '@/views/session-detail-view'

export default function SessionDetailIndexScreen() {
  return (
    <AccessGate path="/session/[date]/[index]">
      <SessionDetailView />
    </AccessGate>
  )
}