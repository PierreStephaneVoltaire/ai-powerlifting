import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Switch, Text, View } from 'react-native'
import { nativeFetch } from '@/domains/auth'
import type { ProgramBlockIndexEntry } from '@/domains/profiles/programs'
import { useWeightUnit } from '@/domains/settings'
import { formatWeightWithUnit } from '@/lib/units'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { runExport } from '@/domains/exports/export-actions'
import type { ExportFormat } from '@/domains/exports/api'
import { resolveReport } from './api'
import { Card, CardTitle, LinkButton, Muted } from './ui'
import { toggleBlockSelection } from './lifetime-compare-model'
import { LifetimeDetails, type LifetimeDetailsData } from './lifetime-details'

type IndexedBlock = ProgramBlockIndexEntry & { stored?: boolean }
type ComparisonRow = { blockKey: string; label: string; startDate: string; endDate: string; startTotalKg: number | null; endTotalKg: number | null; actualTotalKg: number | null; estimatedDots: number | null; compliancePct: number | null; fatigueIndex: number | null; totalVolumeKg: number; competitions?: { name: string; date: string; status: string; targetTotalKg?: number | null; resultTotalKg?: number | null; projectedTotalKg?: number | null }[]; goals?: { id: string; title: string; targetTotalKg?: number | null }[] }
type Report = { cache_miss?: boolean; overall_summary?: string; insufficient_data_reason?: string; [key: string]: unknown }
type Comparison = { report: Report; deterministic?: LifetimeDetailsData & { rows: ComparisonRow[]; lifetime?: { current_vs_history?: { label: string; metrics: { metric: string; current: number; min: number; median: number; max: number; position: string }[] } } } }

const REPORT_FIELDS = ['similarities', 'differences', 'what_works', 'what_does_not_work', 'lift_specific_insights', 'multi_block_exercise_roi', 'cross_block_correlations', 'pattern_detections', 'volume_dose_response', 'bodyweight_relationships', 'training_day_frequency', 'best_value_blocks', 'projection_accuracy', 'progress_dropoff_points', 'fatigue_patterns', 'data_limits']

function itemText(value: unknown): string {
  if (Array.isArray(value)) return value.map(itemText).filter(Boolean).join(' · ')
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => {
    const text = itemText(item)
    return text ? `${key.replace(/_/g, ' ')}: ${text}` : ''
  }).filter(Boolean).join(' · ')
  return String(value ?? '')
}

async function compare(blockKeys: string[], refresh: boolean): Promise<Comparison> {
  const result = await nativeFetch<Comparison>('/analytics/block-comparison/ai', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blockKeys, refresh, cacheOnly: !refresh }),
  })
  return { ...result, report: await resolveReport(result.report, !refresh) }
}

export function LifetimeComparePanel({ readOnly = false }: { readOnly?: boolean }) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const [blocks, setBlocks] = useState<IndexedBlock[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [result, setResult] = useState<Comparison | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const request = useRef(0)

  useEffect(() => {
    let active = true
    const token = ++request.current
    nativeFetch<IndexedBlock[]>('/analytics/blocks').then(async items => {
      if (!active) return
      setBlocks(items)
      const keys = items.filter(block => !block.isCurrent && block.stored).map(block => block.blockKey)
      setSelected(keys)
      if (keys.length) {
        const cached = await compare(keys, false)
        if (active && token === request.current) setResult(cached)
      }
    }).catch(() => { if (active) { setError(true); setBlocks([]) } })
    return () => { active = false; request.current += 1 }
  }, [])

  const run = async () => {
    const token = ++request.current
    setBusy(true)
    setError(false)
    try { const next = await compare(selected, true); if (token === request.current) setResult(next) }
    catch { if (token === request.current) setError(true) }
    finally { if (token === request.current) setBusy(false) }
  }

  const store = async (blockKey: string) => {
    setBusy(true)
    setError(false)
    try {
      await nativeFetch(`/analytics/blocks/${encodeURIComponent(blockKey)}/analysis?refresh=false`)
      setBlocks(await nativeFetch<IndexedBlock[]>('/analytics/blocks'))
      setSelected(previous => [...new Set([...previous, blockKey])])
      setResult(null)
    } catch { setError(true) } finally { setBusy(false) }
  }

  const exportLifetime = async (format: ExportFormat) => {
    try { const outcome = await runExport({ kind: 'lifetime', format }); if (outcome.status === 'expired') Alert.alert(t('exports.expired')) }
    catch { Alert.alert(t('exports.failed')) }
  }

  const past = blocks?.filter(block => !block.isCurrent).sort((a, b) => b.endDate.localeCompare(a.endDate)) ?? []
  const current = blocks?.find(block => block.isCurrent)
  const reference = result?.deterministic?.lifetime?.current_vs_history
  return (
    <View style={{ gap: 12 }} testID="analysis-lifetime-compare">
      <Card>
        <CardTitle>{t('analysis.lifetimeCompare')}</CardTitle>
        <Muted>{t('analysis.lifetimeChoose')}</Muted>
        {current ? <Muted>{t('analysis.lifetimeCurrent')}: {current.label}</Muted> : null}
        {blocks === null ? <ActivityIndicator color={colors.accent} /> : null}
        {error ? <Text style={{ color: colors.destructive }}>{t('analysis.failedTitle')}</Text> : null}
        {blocks && past.length === 0 ? <Muted>{t('analysis.lifetimeNoBlocks')}</Muted> : null}
        {past.map(block => <View key={block.blockKey} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Switch value={selected.includes(block.blockKey)} disabled={readOnly || busy || !block.stored} accessibilityLabel={block.label} onValueChange={checked => { request.current += 1; setSelected(previous => toggleBlockSelection(previous, block.blockKey, checked)); setResult(null) }} />
          <View style={{ flex: 1 }}><Text style={{ color: colors.textPrimary }}>{block.label}</Text><Muted>{block.startDate} – {block.endDate}{block.stored ? ` · ${t('analysis.lifetimeStored')}` : ''}</Muted></View>
          {!block.stored && !readOnly ? <LinkButton label={t('analysis.lifetimeStore')} disabled={busy} onPress={() => { void store(block.blockKey) }} /> : null}
        </View>)}
        {!readOnly ? <LinkButton label={t('analysis.lifetimeRun')} disabled={busy || selected.length === 0} onPress={() => { void run() }} /> : null}
        {busy ? <ActivityIndicator color={colors.accent} /> : null}
      </Card>
      {result ? <>
        <Card><CardTitle>{t('analysis.lifetimeSummary')}</CardTitle>
          {result.report.cache_miss ? <Muted>{t('analysis.lifetimeMissing')}</Muted> : <>
            <Muted>{result.report.overall_summary || result.report.insufficient_data_reason || ''}</Muted>
            {REPORT_FIELDS.map(field => {
              const entries = result.report[field]
              return Array.isArray(entries) && entries.length ? <View key={field} style={{ gap: 4 }}><Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{field.replace(/_/g, ' ')}</Text>{entries.map((entry, index) => <Muted key={index}>{itemText(entry)}</Muted>)}</View> : null
            })}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(['xlsx', 'markdown', 'pdf'] as const).map(format => <LinkButton key={format} label={t(`exports.format.${format}`)} onPress={() => { void exportLifetime(format) }} />)}</View>
          </>}
        </Card>
        {reference ? <Card><CardTitle>{reference.label}</CardTitle>{reference.metrics.map((metric, index) => <Muted key={index}>{metric.metric}: {metric.current} · {metric.min}–{metric.max} · {metric.position.replace(/_/g, ' ')}</Muted>)}</Card> : null}
        {result.deterministic ? <LifetimeDetails data={result.deterministic} unit={unit} /> : null}
        {result.deterministic?.rows.map(row => <Card key={row.blockKey}><CardTitle>{row.label}</CardTitle><Muted>{row.startDate} – {row.endDate}</Muted><Muted>{t('analysis.e1rm')}: {formatWeightWithUnit(row.startTotalKg, unit)} → {formatWeightWithUnit(row.endTotalKg, unit)}</Muted><Muted>{t('tools.dots.total')}: {formatWeightWithUnit(row.actualTotalKg, unit)} · DOTS: {row.estimatedDots?.toFixed(1) ?? '--'}</Muted><Muted>{t('analysis.compliance')}: {row.compliancePct?.toFixed(1) ?? '--'}% · {t('analysis.fatigue')}: {row.fatigueIndex?.toFixed(2) ?? '--'} · {t('analysis.volume')}: {formatWeightWithUnit(row.totalVolumeKg, unit)}</Muted>{row.competitions?.map(item => <Muted key={`${item.name}:${item.date}`}>{item.name} · {item.date} · {item.status} · {formatWeightWithUnit(item.resultTotalKg, unit)}</Muted>)}{row.goals?.map(item => <Muted key={item.id}>{item.title} · {formatWeightWithUnit(item.targetTotalKg, unit)}</Muted>)}</Card>)}
      </> : null}
    </View>
  )
}
