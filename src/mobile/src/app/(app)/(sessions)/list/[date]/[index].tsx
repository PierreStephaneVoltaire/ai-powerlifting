import { AccessGate } from '@/features/access-gate/access-gate'
import { SessionDetailView } from '@/features/screens/session-detail-view'

export default function ListSessionDetailIndexScreen() {
  return (
    <AccessGate path="/list/[date]/[index]">
      <SessionDetailView />
    </AccessGate>
  )
}