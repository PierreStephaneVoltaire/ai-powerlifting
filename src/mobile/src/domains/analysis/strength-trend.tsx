import { useEffect, useMemo, useState } from 'react'
import type { Program, WeightEntry } from '@powerlifting/types'
import { fetchWeightLog } from '@/domains/biometrics/api'
import { useDevicePrefs, useWeightUnit } from '@/domains/settings'
import { t } from '@/i18n/strings'
import { Card, CardTitle, Muted } from './ui'
import { formatKg, formatSigned } from './format'
import { strengthTrend } from './strength-calculations'
import type { WeeklyAnalysis } from './types'

export function StrengthTrend({ data, program, start, end }: { data: WeeklyAnalysis; program: Program; start: string; end: string }) {
  const [weights, setWeights] = useState<WeightEntry[]>([])
  const { calculationSex } = useDevicePrefs()
  const { unit } = useWeightUnit()
  useEffect(() => { let active = true; fetchWeightLog().then(entries => { if (active) setWeights(entries) }).catch(() => undefined); return () => { active = false } }, [])
  const trend = useMemo(() => strengthTrend(data.e1rm, weights, program, start, end, calculationSex ?? program.meta.sex ?? null), [data.e1rm, weights, program, start, end, calculationSex])
  if (!trend.rows.length) return null
  return <Card testID="analysis-strength-trend"><CardTitle>{t('analysis.strengthDotsTrend')}</CardTitle>
    {trend.dotsChange !== null ? <Muted>{formatSigned(trend.dotsChange, 2)} DOTS / {t('analysis.week')}</Muted> : null}
    {trend.ipfGlTrend?.change != null ? <Muted>{formatSigned(trend.ipfGlTrend.change, 2)} {trend.ipfGlTrend.mode === 'classic_bench' ? t('maxes.bench') : t('analysis.classic')} GL / {t('analysis.week')}</Muted> : null}
    {trend.rows.map(row => <Muted key={`${row.week}-${row.date}`}>W{row.week}: {(['squat', 'bench', 'deadlift'] as const).map(lift => `${t(`maxes.${lift}`)} ${formatKg(row.lifts[lift], unit)}${row[lift] === null && row.lifts[lift] !== null ? ' *' : ''}`).join(' · ')}{'\n'}{t('tools.dots.total')}: {formatKg(row.total, unit)} · DOTS: {row.dots?.toFixed(2) ?? '--'} · IPF GL: {row.ipfGl?.toFixed(2) ?? '--'} {row.mode === 'classic_bench' ? t('maxes.bench') : row.mode ? t('analysis.classic') : ''}</Muted>)}
  </Card>
}
