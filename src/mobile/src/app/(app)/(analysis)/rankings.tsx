import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function RankingsScreen() {
  return (
    <AccessGate path="/rankings">
      <GatedPlaceholder />
    </AccessGate>
  )
}