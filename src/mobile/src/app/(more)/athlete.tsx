import { AccessGate } from '@/components/access-gate'
import { AthleteDetailsView } from '@/domains/profile'

export default function AthleteScreen() {
  return (
    <AccessGate path="/athlete">
      <AthleteDetailsView />
    </AccessGate>
  )
}
