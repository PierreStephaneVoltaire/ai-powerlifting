import { t } from '@/i18n/strings'
import { Card, CardTitle, Muted } from './ui'
import { titleCase } from './format'
import type { WeeklyAnalysis } from './types'

export function SpecificityFatigueSection({ data }: { data: WeeklyAnalysis }) {
  const specificity = data.specificity_ratio
  const dimensions = data.fatigue_dimensions
  const rows = Object.entries(dimensions?.normalized ?? dimensions?.weekly ?? {}).sort(([a], [b]) => Number(a) - Number(b)).slice(-8)
  return <>
    {specificity ? <Card testID="analysis-specificity"><CardTitle>{t('analysis.specificity')}</CardTitle>
      {data.specificity_target_competition ? <Muted>{data.specificity_target_competition.name} {data.specificity_target_competition.date}</Muted> : <Muted>{t('analysis.specificityNoMeet')}</Muted>}
      {(['narrow', 'broad'] as const).map(key => {
        const band = specificity.expected_band?.[key]
        return <Muted key={key}>{t(key === 'narrow' ? 'analysis.specificityNarrow' : 'analysis.specificityBroad')}: {(specificity[key] * 100).toFixed(1)}%{band ? ` · ${t('analysis.inolTarget')} ${(band.min * 100).toFixed(0)}–${(band.max * 100).toFixed(0)}%` : ''}{specificity[`${key}_status`] ? ` · ${titleCase(specificity[`${key}_status`] ?? '')}` : ''}</Muted>
      })}
      <Muted>{t('analysis.specificityNarrow')}: {specificity.sbd_sets} · {t('analysis.specificityAccessories')}: {(specificity.secondary_sets ?? 0).toFixed(1)} · {t('analysis.sets')}: {specificity.total_sets}</Muted>
      {specificity.flags?.map(flag => <Muted key={flag}>{titleCase(flag)}</Muted>)}
    </Card> : null}
    {dimensions ? <Card testID="analysis-fatigue-dimensions"><CardTitle>{t('analysis.fatigueDimensionsTitle')}</CardTitle>
      {rows.map(([week, values]) => <Muted key={week}>W{week}: {(['axial', 'neural', 'peripheral', 'systemic'] as const).map(key => `${titleCase(key)} ${values[key].toFixed(2)}${dimensions.normalized ? '×' : ''}`).join(' · ')}</Muted>)}
    </Card> : null}
  </>
}
