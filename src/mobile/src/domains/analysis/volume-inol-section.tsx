import { t } from '@/i18n/strings'
import { Card, CardTitle, Muted } from './ui'
import { titleCase } from './format'
import type { WeeklyAnalysis } from './types'

const reference: Record<string, { low: number; high: number }> = {
  squat: { low: 1.6, high: 3.5 },
  bench: { low: 2, high: 5 },
  deadlift: { low: 1, high: 2.5 },
}

export function VolumeInolSection({ data }: { data: WeeklyAnalysis }) {
  const inol = data.inol
  const landmarks = Object.entries(data.volume_landmarks ?? {}).filter(([, value]) => !('status' in value))
  return <>
    {inol?.avg_inol ? <Card testID="analysis-inol"><CardTitle>INOL</CardTitle>
      {Object.entries(inol.avg_inol).map(([lift, fallback]) => {
        const value = inol.lifts?.[lift]?.adjusted ?? fallback
        const phase = inol.phase_adjusted_thresholds?.[lift]
        const target = phase ?? inol.thresholds?.[lift] ?? inol.reference_ranges?.[lift] ?? reference[lift] ?? inol.hristov_reference_range ?? { low: 2, high: 3 }
        const low = phase?.display_low ?? target.low
        const high = phase?.display_high ?? target.high
        const zone = value < low ? 'analysis.inolBelow' : value > high ? 'analysis.inolAbove' : 'analysis.inolWithin'
        return <Muted key={lift}>{titleCase(lift)}: {value.toFixed(2)} · {t(zone)} · {t('analysis.inolTarget')} {target.low.toFixed(1)}–{target.high.toFixed(1)}{inol.recovery_strain?.[lift] ? ` · ${t('analysis.inolRecovery')}` : ''}{inol.ramp_up_grace?.[lift] ? ` · ${t('analysis.inolRamp')}` : ''}</Muted>
      })}
      {inol.flags?.map(flag => <Muted key={flag}>{titleCase(flag)}</Muted>)}
    </Card> : null}
    {landmarks.length ? <Card testID="analysis-volume-landmarks"><CardTitle>{t('analysis.volumeLandmarks')}</CardTitle>
      {landmarks.map(([lift, value]) => 'status' in value ? null : <Muted key={lift}>{titleCase(lift)} · {t('analysis.confidence')}: {titleCase(value.confidence)}{'\n'}{(['mv', 'mev', 'mav', 'mrv'] as const).map(key => `${key.toUpperCase()}: ${value[key] == null ? '--' : value[key].toFixed(1)} ${t('analysis.sets')}`).join(' · ')}</Muted>)}
    </Card> : null}
  </>
}
