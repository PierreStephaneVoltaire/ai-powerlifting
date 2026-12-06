import { AccessGate } from '@/features/access-gate/access-gate'
import { BiometricsView } from '@/features/screens/biometrics-view'

export default function BiometricsScreen() {
  return (
    <AccessGate path="/biometrics">
      <BiometricsView />
    </AccessGate>
  )
}