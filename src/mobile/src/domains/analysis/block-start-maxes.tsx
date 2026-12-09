import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { nativeFetch } from '@/domains/auth'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import type { BlockStrengthSummary } from '@/domains/profiles/programs'
import { Card, CardTitle, LinkButton, Muted } from './ui'
import { parseStartMaxes } from './block-start-maxes-model'

type Lift = 'squat' | 'bench' | 'deadlift'
type ManualMaxes = Record<`${Lift}_kg`, number | null>
const LIFTS: Lift[] = ['squat', 'bench', 'deadlift']

export function BlockStartMaxes({ blockKey, strength, manual, readOnly, onSaved }: {
  blockKey: string
  strength: BlockStrengthSummary | null | undefined
  manual?: Partial<ManualMaxes> | null
  readOnly: boolean
  onSaved: () => Promise<void>
}) {
  const colors = useThemeColors()
  const [draft, setDraft] = useState<Record<Lift, string>>(() => Object.fromEntries(
    LIFTS.map(lift => [lift, String(manual?.[`${lift}_kg`] ?? strength?.[lift] ?? '')]),
  ) as Record<Lift, string>)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const values = parseStartMaxes(LIFTS.map(lift => draft[lift]))
    if (!values) {
      setError(t('analysis.blockStartMaxesInvalid'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      await nativeFetch(`/analytics/blocks/${encodeURIComponent(blockKey)}/start-maxes`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ squat_kg: values[0], bench_kg: values[1], deadlift_kg: values[2] }),
      })
      await onSaved()
    } catch { setError(t('analysis.blockStartMaxesFailed')) } finally { setSaving(false) }
  }

  return (
    <Card testID="analysis-block-start-maxes">
      <CardTitle>{t('analysis.blockStartMaxes')}</CardTitle>
      <Muted>{t('analysis.blockStartMaxesHint')}</Muted>
      {LIFTS.map(lift => (
        <View key={lift} style={{ gap: 4 }}>
          <Text style={{ color: colors.textSecondary }}>{t(`maxes.${lift}`)} (kg)</Text>
          <TextInput value={draft[lift]} onChangeText={value => setDraft(previous => ({ ...previous, [lift]: value }))} editable={!readOnly && !saving} keyboardType="decimal-pad" accessibilityLabel={`${t(`maxes.${lift}`)} (kg)`} testID={`block-start-${lift}`} style={{ color: colors.textPrimary, backgroundColor: colors.bgElevated, borderRadius: 8, padding: 10 }} />
        </View>
      ))}
      {error ? <Text style={{ color: colors.destructive }}>{error}</Text> : null}
      {!readOnly ? <LinkButton label={saving ? t('common.loading') : t('common.save')} onPress={() => { void save() }} disabled={saving} /> : null}
    </Card>
  )
}
