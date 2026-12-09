import { useEffect, useState } from 'react'
import type { UserCompetition } from '@powerlifting/types'
import { Text, View } from 'react-native'
import { fetchUserCompetitions } from '@/domains/competitions'
import { useEntry } from '@/domains/entry'
import { useWeightUnit } from '@/domains/settings'
import { formatWeightWithUnit } from '@/lib/units'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { Card, CardTitle, Muted } from './ui'

export function CompetitionsSection() {
  const [competitions, setCompetitions] = useState<UserCompetition[]>([])
  const [error, setError] = useState(false)
  const { selectedAthlete } = useEntry()
  const { unit } = useWeightUnit()
  const colors = useThemeColors()

  useEffect(() => {
    let active = true
    fetchUserCompetitions().then(items => {
      if (active) { setError(false); setCompetitions(items.filter(item => ['optional', 'confirmed', 'completed'].includes(item.user_status)).sort((a, b) => a.start_date.localeCompare(b.start_date))) }
    }).catch(() => { if (active) { setCompetitions([]); setError(true) } })
    return () => { active = false }
  }, [selectedAthlete])

  if (!error && competitions.length === 0) return null
  return (
    <Card testID="analysis-competitions">
      <CardTitle>{t('nav.competitions')}</CardTitle>
      {error ? <Muted>{t('competitions.loadFailed')}</Muted> : competitions.map(item => (
        <View key={item.master_id} style={{ gap: 3, paddingVertical: 6 }}>
          <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{item.name}</Text>
          <Muted>{item.start_date} · {t(`competitions.status.${item.user_status}`)}</Muted>
          {item.results ? <Muted>{t('maxes.squat')}: {formatWeightWithUnit(item.results.squat_kg, unit)} · {t('maxes.bench')}: {formatWeightWithUnit(item.results.bench_kg, unit)} · {t('maxes.deadlift')}: {formatWeightWithUnit(item.results.deadlift_kg, unit)} · {t('tools.dots.total')}: {formatWeightWithUnit(item.results.total_kg, unit)}</Muted> : null}
        </View>
      ))}
    </Card>
  )
}
