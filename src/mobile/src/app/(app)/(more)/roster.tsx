import { EntryGate } from '@/domains/entry/entry-gate'
import { RosterView } from '@/domains/entry/roster-view'

export default function RosterScreen() {
  return (
    <EntryGate>
      <RosterView />
    </EntryGate>
  )
}