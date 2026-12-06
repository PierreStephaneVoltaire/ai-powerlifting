import { AccessGate } from '@/features/access-gate/access-gate'
import { BiometricsView } from '@/features/screens/biometrics-view'

export default function DietScreen() {
  return (
    <AccessGate path="/diet">
      <BiometricsView />
    </AccessGate>
  )
}