import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function RankingsScreen() {
  return (
    <AccessGate path="/rankings">
      <GatedPlaceholder />
    </AccessGate>
  )
}