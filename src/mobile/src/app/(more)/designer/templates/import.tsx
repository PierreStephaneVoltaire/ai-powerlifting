import { AccessGate } from '@/components/access-gate'
import { useLocalSearchParams } from 'expo-router'
import { firstParam } from '@/lib/route-params'
import { TemplateImportView } from '@/domains/templates/template-import-view'

export default function TemplateImportScreen() {
  const params = useLocalSearchParams()
  const jobId = firstParam(params.job_id)
  return (
    <AccessGate path="/designer/templates/import">
      <TemplateImportView jobId={jobId} />
    </AccessGate>
  )
}
