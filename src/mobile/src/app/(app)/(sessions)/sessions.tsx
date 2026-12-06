import { AccessGate } from '@/components/access-gate'
import { EntryGate } from '@/domains/entry'
import { SessionsViewContainer } from '@/domains/sessions/sessions-view'

export default function SessionsScreen() {
  return (
    <AccessGate path="/sessions">
      <EntryGate>
        <SessionsViewContainer />
      </EntryGate>
    </AccessGate>
  )
}