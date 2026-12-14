import { useState } from 'react'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { NativeChart } from '@/ui/native-chart'
import { CollapsibleSection } from '@/ui/collapsible-section'
import { Card, CardTitle, Muted } from './ui'
import { formatSigned, titleCase } from './format'
import type { WeeklyAnalysis } from './types'

const SPECIFICITY_BAND_LABELS: Record<string, string> = {
  '16_plus': '16+ weeks out',
  '12_to_16': '12-16 weeks out',
  '8_to_12': '8-12 weeks out',
  '4_to_8': '4-8 weeks out',
  '0_to_4': '0-4 weeks out',
}

function specificityLabel(label: string): string {
  const mapped = SPECIFICITY_BAND_LABELS[label]
  if (mapped) return mapped
  return titleCase(label.replace(/_/g, ' '))
}

function stripDeviationPrefix(message: string): string {
  return message.replace(/^(?:significant deviation\s*[:\-–—]\s*)+/i, '')
}

export function PeakingSection({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const [dailyOpen, setDailyOpen] = useState(false)
  const timeline = data.peaking_timeline
  const decoupling = data.decoupling && !('status' in data.decoupling) ? data.decoupling : null
  const taper = data.taper_quality && !('status' in data.taper_quality) ? data.taper_quality : null
  const tsbPoints = (timeline?.series ?? [])
    .map(point => ({ x: point.date, y: point.actual_tsb ?? point.projected_tsb ?? null }))
    .filter((point): point is { x: string; y: number } => typeof point.y === 'number' && Number.isFinite(point.y))
  return <>
    {timeline ? <Card testID="analysis-peaking-timeline">
      <CardTitle>{t('analysis.peakingTimeline')}</CardTitle>
      <Muted>{timeline.status_label}: {timeline.status === 'insufficient_data' ? timeline.reason ?? stripDeviationPrefix(timeline.status_message) : stripDeviationPrefix(timeline.status_message)}</Muted>
      {timeline.current_tsb != null ? <Muted>{`TSB: ${timeline.current_tsb.toFixed(1)}`}</Muted> : null}
      {timeline.peak_date || timeline.closest_peak_date ? <Muted>{t('analysis.peakDate')}: {timeline.peak_date ?? timeline.closest_peak_date}</Muted> : null}
      {timeline.peak_window ? <Muted>{t('analysis.peakWindow')}: {`${timeline.peak_window.min.toFixed(1)}-${timeline.peak_window.max.toFixed(1)} TSB`}</Muted> : null}
      {timeline.peak_delta_days == null ? <Muted>{t('analysis.peakOffsetUnknown')}</Muted> : timeline.peak_delta_days === 0 ? <Muted>{t('analysis.peakOffsetOnDay')}</Muted> : <Muted>{t(timeline.peak_delta_days > 0 ? 'analysis.peakOffsetEarly' : 'analysis.peakOffsetLate', { days: Math.abs(timeline.peak_delta_days) })}</Muted>}
      {!timeline.peak_date && timeline.closest_projected_tsb != null ? <Muted>{`TSB: ${timeline.closest_projected_tsb.toFixed(1)}`}</Muted> : null}
      {timeline.future_unresolved_sets ? <Muted>{t('analysis.peakUnresolved', { count: timeline.future_unresolved_sets })}</Muted> : null}
      {timeline.comp_date ? <Muted>{t('analysis.competitionDate')}: {timeline.comp_date}</Muted> : null}
      {tsbPoints.length > 1 ? (
        <NativeChart
          type="line"
          data={tsbPoints}
          color={colors.accent}
          height={160}
          testID="analysis-tsb-chart"
        />
      ) : null}
      {timeline.series?.length || timeline.specificity_bands?.length ? (
        <CollapsibleSection label={t('analysis.specificityBands')} isOpen={dailyOpen} onOpenChange={setDailyOpen}>
          <>
            {(timeline.specificity_bands ?? []).map(band => <Muted key={`${band.label}-${band.start_date}`}>{`${specificityLabel(band.label)} (${band.start_date}-${band.end_date}) · ${t('analysis.specificityNarrow')} ${band.narrow.min.toFixed(2)}-${band.narrow.max.toFixed(2)} · ${t('analysis.specificityBroad')} ${band.broad.min.toFixed(2)}-${band.broad.max.toFixed(2)}`}</Muted>)}
            {timeline.series?.map(point => <Muted key={`daily-${point.date}`}>{`${point.date}: ${point.actual_tsb != null ? `${t('analysis.actualForm')} ${point.actual_tsb.toFixed(1)}` : ''}${point.actual_tsb != null && point.projected_tsb != null ? ' · ' : ''}${point.projected_tsb != null ? `${t('analysis.projectedForm')} ${point.projected_tsb.toFixed(1)}` : ''}`}</Muted>)}
            {timeline.specificity_points?.map(point => <Muted key={`spec-${point.date}`}>{`${point.date}: ${t('analysis.specificityNarrow')} ${point.narrow.toFixed(2)} · ${t('analysis.specificityBroad')} ${point.broad.toFixed(2)}`}</Muted>)}
          </>
        </CollapsibleSection>
      ) : null}
    </Card> : null}
    {data.decoupling ? <Card testID="analysis-strength-fatigue">
      <CardTitle>{t('analysis.strengthFatigue')}</CardTitle>
      {decoupling?.current ? <>
        <Muted>{formatSigned(decoupling.current.decoupling, 2)}</Muted>
        <Muted>{t('analysis.strengthTrend')}: {formatSigned(decoupling.current.e1rm_slope_pct_per_week, 2)}% / {t('analysis.week')}</Muted>
        <Muted>{t('analysis.fatigueTrend')}: {formatSigned(decoupling.current.fi_slope_pct_points_per_week, 2)} pp / {t('analysis.week')}</Muted>
        {decoupling.flags.map(flag => <Muted key={flag}>{titleCase(flag)}</Muted>)}
        {decoupling.series.slice(-4).map(point => <Muted key={point.week_start}>{`${point.week_start}: ${formatSigned(point.decoupling, 2)}`}</Muted>)}
      </> : <Muted>{'status' in data.decoupling ? data.decoupling.reason : '--'}</Muted>}
    </Card> : null}
    {taper ? <Card testID="analysis-taper-quality">
      <CardTitle>{t('analysis.taperQuality')}: {titleCase(taper.label)}</CardTitle>
      <Muted>{`${taper.score.toFixed(0)} / 100 · ${taper.weeks_to_comp.toFixed(1)} ${t('analysis.weeksOut')}`}</Muted>
      <Muted>{t('analysis.taperVolume')}: {`${(taper.components.volume_reduction * 100).toFixed(0)}%`}</Muted>
      <Muted>{t('analysis.taperIntensity')}: {`${(taper.components.intensity_maintained * 100).toFixed(0)}%`}</Muted>
      <Muted>{t('analysis.fatigueTrend')}: {`${(taper.components.fatigue_trend * 100).toFixed(0)}%`}</Muted>
      <Muted>TSB: {(taper.components.tsb * 100).toFixed(0)}%</Muted>
    </Card> : null}
  </>
}
