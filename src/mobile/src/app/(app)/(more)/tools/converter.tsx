import { AccessGate } from '@/components/access-gate'
import { ConverterToolView } from '@/domains/tools/converter-tool-view'

export default function UnitConverterScreen() {
  return (
    <AccessGate path="/tools/converter">
      <ConverterToolView />
    </AccessGate>
  )
}
