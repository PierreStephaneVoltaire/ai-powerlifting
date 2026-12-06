import { AccessGate } from '@/components/access-gate'
import { BiometricsView } from '@/domains/biometrics/biometrics-view'

export default function BiometricsScreen() {
  return (
    <AccessGate path="/biometrics">
      <BiometricsView />
    </AccessGate>
  )
}