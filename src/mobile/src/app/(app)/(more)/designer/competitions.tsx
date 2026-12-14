import { AccessGate } from '@/components/access-gate'
import { CompetitionsView } from '@/domains/competitions'

export default function DesignerCompetitionsScreen() {
  return (
    <AccessGate path="/designer/competitions">
      <CompetitionsView />
    </AccessGate>
  )
}
