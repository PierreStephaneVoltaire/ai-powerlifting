import { AccessGate } from '@/components/access-gate'
import { CustomFramesView } from '@/domains/analysis'

export default function CustomFramesScreen() {
  return (
    <AccessGate path="/analysis/custom-frames">
      <CustomFramesView />
    </AccessGate>
  )
}
