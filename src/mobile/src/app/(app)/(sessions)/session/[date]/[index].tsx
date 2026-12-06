import { AccessGate } from '@/features/access-gate/access-gate'
import { SessionDetailView } from '@/features/screens/session-detail-view'

export default function SessionDetailIndexScreen() {
  return (
    <AccessGate path="/session/[date]/[index]">
      <SessionDetailView />
    </AccessGate>
  )
}