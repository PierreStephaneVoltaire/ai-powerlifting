import { AccessGate } from '@/components/access-gate'
import { RankingsView } from '@/domains/analysis'

export default function RankingsScreen() {
  return (
    <AccessGate path="/rankings">
      <RankingsView />
    </AccessGate>
  )
}
