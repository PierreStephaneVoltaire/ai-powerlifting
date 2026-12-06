import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function RankingsScreen() {
  return (
    <AccessGate path="/rankings">
      <GatedPlaceholder />
    </AccessGate>
  )
}