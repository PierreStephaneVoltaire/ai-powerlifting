import { AccessGate } from '@/components/access-gate'
import { ExportsView } from '@/domains/exports'

export default function ExportsScreen() {
  return (
    <AccessGate path="/exports">
      <ExportsView />
    </AccessGate>
  )
}
