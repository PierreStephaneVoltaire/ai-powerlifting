import { useMemo } from 'react'
import type { Program } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { Card, CardTitle, Muted } from './ui'
import { calculateNutritionTrend } from './nutrition-calculations'
import { formatSigned } from './format'

export function NutritionTrend({ program, start, end }: { program: Program; start: string; end: string }) {
  const result = useMemo(() => calculateNutritionTrend(program, start, end), [program, start, end])
  if (!result) return null
  const sleep = result.values.find(value => value.key === 'avg_sleep_hours')
  return <>
    {sleep && sleep.average !== null ? <Card testID="analysis-sleep-trend"><CardTitle>{t('biometrics.sleep')}</CardTitle><Muted>{sleep.average} h</Muted>{sleep.delta !== null ? <Muted>{formatSigned(sleep.delta)} h / {t('analysis.week')}</Muted> : null}{sleep.points.map(point => <Muted key={point.date}>{point.date.slice(5)}: {point.value.toFixed(1)} h</Muted>)}</Card> : null}
    <Card testID="analysis-nutrition-trend"><CardTitle>{t('biometrics.nutritionTrendTitle')}</CardTitle>{result.values.filter(value => value.key !== 'avg_sleep_hours' && value.average !== null).map(value => <Muted key={value.key}>{t(value.label)}: {value.average}{value.key === 'water_intake' ? ` ${result.waterUnit === 'litres' ? 'L' : 'cups'}` : value.suffix}{value.delta !== null ? ` (${formatSigned(value.delta)} / ${t('analysis.week')})` : ''}</Muted>)}<Muted>{t('biometrics.consistency')}: {result.consistency}%</Muted></Card>
  </>
}
