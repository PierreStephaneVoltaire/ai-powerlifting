import { AccessGate } from '@/components/access-gate'
import { SessionsAgendaView } from '@/domains/sessions/sessions-agenda-view'

export default function SessionsScreen() {
  return (
    <AccessGate path="/sessions">
      <SessionsAgendaView />
    </AccessGate>
  )
}