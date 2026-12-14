import { AccessGate } from '@/components/access-gate'
import { GlossaryView } from '@/domains/glossary'

export default function DesignerGlossaryScreen() {
  return (
    <AccessGate path="/designer/glossary">
      <GlossaryView />
    </AccessGate>
  )
}
