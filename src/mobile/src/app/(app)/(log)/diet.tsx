import { AccessGate } from '@/components/access-gate'
import { BiometricsView } from '@/domains/biometrics'

export default function DietScreen() {
  return (
    <AccessGate path="/diet">
      <BiometricsView />
    </AccessGate>
  )
}
