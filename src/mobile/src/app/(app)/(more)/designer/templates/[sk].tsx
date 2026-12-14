import { AccessGate } from '@/components/access-gate'
import { useLocalSearchParams } from 'expo-router'
import { firstParam } from '@/lib/route-params'
import { TemplateDetailView } from '@/domains/templates/template-detail-view'

export default function TemplateDetailScreen() {
  const params = useLocalSearchParams()
  const sk = firstParam(params.sk)
  return (
    <AccessGate path="/designer/templates/[sk]">
      <TemplateDetailView sk={sk} />
    </AccessGate>
  )
}
