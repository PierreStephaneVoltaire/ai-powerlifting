import { AccessGate } from '@/components/access-gate'
import { SessionsViewContainer } from '@/domains/sessions/sessions-view'

export default function SessionsScreen() {
  return (
    <AccessGate path="/sessions">
      <SessionsViewContainer />
    </AccessGate>
  )
}