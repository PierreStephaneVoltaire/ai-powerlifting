import { useEffect, useMemo, useState } from 'react'
import type { Program, WeightEntry } from '@powerlifting/types'
import { fetchWeightLog } from '@/domains/biometrics/api'
import { useWeightUnit } from '@/domains/settings'
import { t } from '@/i18n/strings'
import { Card, CardTitle, Muted } from './ui'
import { formatKg, formatSigned } from './format'
import { toDisplayWeight } from '@/lib/units'
import { calculateBodyweightTrend } from './bodyweight-calculations'

export function BodyweightTrend({ program, start, end }: { program: Program; start: string; end: string }) {
  const [weights, setWeights] = useState<WeightEntry[]>([])
  const { unit } = useWeightUnit()
  useEffect(() => {
    let active = true
    fetchWeightLog().then(entries => { if (active) setWeights(entries) }).catch(() => undefined)
    return () => { active = false }
  }, [])
  const trend = useMemo(() => calculateBodyweightTrend(program, weights, start, end), [weights, program, start, end])
  if (!trend) return null
  return <Card testID="analysis-bodyweight-trend">
    <CardTitle>{t('dashboard.bodyweight')}</CardTitle>
    <Muted>{t('analysis.latest')}: {formatKg(trend.latest, unit)}</Muted>
    {trend.delta !== null ? <Muted>{t('analysis.delta')}: {formatSigned(toDisplayWeight(trend.delta, unit))} {unit} / {t('analysis.week')}</Muted> : null}
    {trend.entries.map(([date, kg]) => <Muted key={date}>{date.slice(5)}: {formatKg(kg, unit)}</Muted>)}
  </Card>
}
