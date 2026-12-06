import { AccessGate } from '@/components/access-gate'
import { useLocalSearchParams } from 'expo-router'
import { firstParam } from '@/lib/route-params'
import { TemplateEditView } from '@/domains/templates/template-edit-view'

export default function TemplateEditScreen() {
  const params = useLocalSearchParams()
  const sk = firstParam(params.sk)
  return (
    <AccessGate path="/designer/templates/[sk]/edit">
      <TemplateEditView sk={sk} />
    </AccessGate>
  )
}
