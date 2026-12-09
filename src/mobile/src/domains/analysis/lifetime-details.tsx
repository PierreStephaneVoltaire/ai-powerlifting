import { Text, View } from 'react-native'
import { NativeChart } from '@/ui/native-chart'
import { formatSignedWeight, formatWeightWithUnit, toDisplayWeight, type WeightUnit } from '@/lib/units'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { Card, CardTitle, Muted } from './ui'
import { trendPoints } from './lifetime-trend-model'

export interface LifetimeDetailsData {
  exerciseRoi?: { exercise: string; blockCount: number; totalSets: number; totalVolumeKg: number; positiveSignals: number; negativeSignals: number; unclearSignals: number; correlatedLifts: string[]; confidence: string; summary: string; blocks: { blockKey: string; label: string; sets: number }[] }[]
  patternSignals?: { kind: string; finding: string; evidence: string; confidence: string }[]
  correlationFindings?: { blockKey: string; label: string; exercise: string; lift: string; direction: string; strength: string; reasoning: string; caveat: string }[]
  trendSeries?: { blockKey: string; label: string; weekNumber: number; e1rmTotalKg: number | null; estimatedDots: number | null; volumeKg: number | null; trainingDays: number | null }[]
  liftDoseResponse?: { blockKey: string; label: string; lift: string; avgInol: number | null; sets: number; volumeKg: number; strengthDeltaKg: number | null; responsePer1000Kg: number | null }[]
  trainingDayResponse?: { blockKey: string; label: string; completedWeeks: number; totalTrainingDays: number; avgTrainingDaysPerWeek: number | null; strengthDeltaKg: number | null; compliancePct: number | null }[]
  volumeTolerance?: { status: string; confidence: string; sampleSize: number; requiredSampleSize: number; message: string; byLift: Record<string, { bestObservedAvgInol: number | null; positiveDeltaBlocks: number }> }
  missingDataSummary?: { blockKey: string; label: string; flags: { code: string; label: string; severity: string }[] }[]
}

const CHARTS: { key: 'e1rmTotalKg' | 'estimatedDots' | 'volumeKg' | 'trainingDays'; label: StringKey; weight: boolean }[] = [
  { key: 'e1rmTotalKg', label: 'analysis.lifetimeTotalTrend', weight: true },
  { key: 'estimatedDots', label: 'analysis.lifetimeDotsTrend', weight: false },
  { key: 'volumeKg', label: 'analysis.lifetimeVolumeTrend', weight: true },
  { key: 'trainingDays', label: 'analysis.lifetimeDaysTrend', weight: false },
]

export function LifetimeDetails({ data, unit }: { data: LifetimeDetailsData; unit: WeightUnit }) {
  const colors = useThemeColors()
  const blockKeys = [...new Set((data.trendSeries ?? []).map(point => point.blockKey))]
  return <>
    {CHARTS.map(chart => <Card key={chart.key}>
      <CardTitle>{t(chart.label)}{chart.weight ? ` (${unit})` : ''}</CardTitle>
      {blockKeys.map(key => {
        const rows = (data.trendSeries ?? []).filter(point => point.blockKey === key).sort((a, b) => a.weekNumber - b.weekNumber)
        const points = trendPoints(rows, row => row[chart.key], value => chart.weight ? toDisplayWeight(value, unit) : value)
        return points.length ? <View key={key}><Muted>{rows[0]?.label}</Muted><NativeChart type="line" data={points} color={colors.accent} height={160} /></View> : null
      })}
    </Card>)}
    <Card><CardTitle>{t('analysis.lifetimeDose')}</CardTitle>{(data.liftDoseResponse ?? []).map(item => <View key={`${item.blockKey}:${item.lift}`} style={{ paddingVertical: 6 }}><Text style={{ color: colors.textPrimary }}>{item.label} · {item.lift}</Text><Muted>INOL: {item.avgInol?.toFixed(2) ?? '--'} · {item.sets} {t('analysis.sets')} · {formatWeightWithUnit(item.volumeKg, unit)}</Muted><Muted>{t('analysis.lifetimeDelta')}: {formatSignedWeight(item.strengthDeltaKg, unit)} · kg / 1k: {item.responsePer1000Kg?.toFixed(2) ?? '--'}</Muted></View>)}</Card>
    <Card><CardTitle>{t('analysis.lifetimeDayResponse')}</CardTitle>{(data.trainingDayResponse ?? []).map(item => <View key={item.blockKey} style={{ paddingVertical: 6 }}><Text style={{ color: colors.textPrimary }}>{item.label}</Text><Muted>{item.completedWeeks} {t('analysis.week')} · {item.totalTrainingDays} · {t('analysis.lifetimeAverageDays')}: {item.avgTrainingDaysPerWeek?.toFixed(2) ?? '--'}</Muted><Muted>{t('analysis.lifetimeDelta')}: {formatSignedWeight(item.strengthDeltaKg, unit)} · {t('analysis.compliance')}: {item.compliancePct?.toFixed(1) ?? '--'}%</Muted></View>)}</Card>
    {data.volumeTolerance ? <Card><CardTitle>{t('analysis.lifetimeTolerance')}</CardTitle><Muted>{data.volumeTolerance.message}</Muted><Muted>{data.volumeTolerance.confidence} · {data.volumeTolerance.sampleSize}/{data.volumeTolerance.requiredSampleSize}</Muted>{Object.entries(data.volumeTolerance.byLift ?? {}).map(([lift, value]) => <Muted key={lift}>{lift}: INOL {value.bestObservedAvgInol?.toFixed(2) ?? '--'} · {value.positiveDeltaBlocks}</Muted>)}</Card> : null}
    <Card><CardTitle>{t('analysis.lifetimeQuality')}</CardTitle>{(data.missingDataSummary ?? []).map(item => <View key={item.blockKey} style={{ paddingVertical: 6 }}><Text style={{ color: colors.textPrimary }}>{item.label}</Text>{item.flags.map(flag => <Muted key={flag.code}>{flag.severity}: {flag.label}</Muted>)}</View>)}</Card>
    <Card><CardTitle>{t('analysis.lifetimeRoi')}</CardTitle>
      {(data.exerciseRoi ?? []).map(item => <View key={item.exercise} style={{ gap: 3, paddingVertical: 6 }}>
        <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{item.exercise}</Text>
        <Muted>{item.blockCount} · {item.totalSets} {t('analysis.sets')} · {formatWeightWithUnit(item.totalVolumeKg, unit)} · {item.confidence}</Muted>
        <Muted>{t('analysis.lifetimeSignals', { positive: String(item.positiveSignals), negative: String(item.negativeSignals), unclear: String(item.unclearSignals) })} · {item.correlatedLifts.join(', ')}</Muted>
        <Muted>{item.summary}</Muted><Muted>{item.blocks.map(block => `${block.label}: ${block.sets}`).join(' · ')}</Muted>
      </View>)}
    </Card>
    <Card><CardTitle>{t('analysis.lifetimePatterns')}</CardTitle>{(data.patternSignals ?? []).map((item, index) => <View key={index} style={{ paddingVertical: 6 }}><Text style={{ color: colors.textPrimary }}>{item.finding}</Text><Muted>{item.kind} · {item.confidence} · {item.evidence}</Muted></View>)}</Card>
    <Card><CardTitle>{t('analysis.lifetimeCorrelations')}</CardTitle>{(data.correlationFindings ?? []).map((item, index) => <View key={index} style={{ paddingVertical: 6 }}><Text style={{ color: colors.textPrimary }}>{item.exercise} → {item.lift}</Text><Muted>{item.label} · {item.direction} · {item.strength}</Muted><Muted>{item.reasoning || item.caveat}</Muted></View>)}</Card>
  </>
}
