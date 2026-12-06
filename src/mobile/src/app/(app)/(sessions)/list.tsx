import { AccessGate } from '@/components/access-gate'
import { EntryGate } from '@/domains/entry'
import { SessionsViewContainer } from '@/domains/sessions/sessions-view'

export default function SessionListScreen() {
  return (
    <AccessGate path="/list">
      <EntryGate>
        <SessionsViewContainer testID="sessions-list-view" />
      </EntryGate>
    </AccessGate>
  )
}
