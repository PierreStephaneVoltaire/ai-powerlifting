import { AccessGate } from '@/components/access-gate'
import { useLocalSearchParams } from 'expo-router'
import { firstParam } from '@/lib/route-params'
import { ImportWizardView } from '@/domains/import/import-wizard-view'

export default function DesignerImportScreen() {
  const params = useLocalSearchParams()
  const importId = firstParam(params.import_id)
  return (
    <AccessGate path="/designer/import">
      <ImportWizardView importId={importId} />
    </AccessGate>
  )
}
