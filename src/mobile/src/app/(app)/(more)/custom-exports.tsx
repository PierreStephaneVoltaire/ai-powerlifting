import { AccessGate } from '@/components/access-gate'
import { CustomExportsView } from '@/domains/custom-exports'

export default function CustomExportsScreen() {
  return (
    <AccessGate path="/custom-exports">
      <CustomExportsView />
    </AccessGate>
  )
}