import { AccessGate } from '@/components/access-gate'
import { BiometricsView } from '@/views/biometrics-view'

export default function DietScreen() {
  return (
    <AccessGate path="/diet">
      <BiometricsView />
    </AccessGate>
  )
}