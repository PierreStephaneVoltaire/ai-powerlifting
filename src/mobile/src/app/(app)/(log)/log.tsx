import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function LogScreen() {
  return (
    <AccessGate path="/log">
      <GatedPlaceholder />
    </AccessGate>
  )
}