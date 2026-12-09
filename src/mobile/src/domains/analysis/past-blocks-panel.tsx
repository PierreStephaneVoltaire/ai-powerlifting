import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Text, View } from 'react-native'
import { nativeFetch } from '@/domains/auth'
import { useWeightUnit } from '@/domains/settings'
import { formatWeightWithUnit } from '@/lib/units'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import type { BlockAnalysisBundle, ProgramBlockIndexEntry } from '@/domains/profiles/programs'
import { AcwrCard, ComplianceCard, FatigueCard, ReadinessCard } from './summary-cards'
import { Card, CardTitle, LinkButton, Muted } from './ui'
import { AiReportCard, type AiReportState } from './ai-report-card'
import { fetchBlockProgramEvaluation } from './api'
import { runExport } from '@/domains/exports/export-actions'
import type { ExportFormat } from '@/domains/exports/api'
import { BlockStartMaxes } from './block-start-maxes'

interface BlockMetadata extends ProgramBlockIndexEntry {
  dataQualityFlags?: { code: string; label: string; severity: 'info' | 'warning' | 'critical' }[]
  linkedCompetition?: { name: string; date: string } | null
}

type FullBlockBundle = BlockAnalysisBundle & {
  historical: BlockAnalysisBundle['historical'] & {
    manualStartMaxes?: { squat_kg: number | null; bench_kg: number | null; deadlift_kg: number | null } | null
    missingData?: { code: string; label: string; severity: 'info' | 'warning' | 'critical' }[]
  }
}

const EMPTY_REPORT: AiReportState = { loading: false, error: null, correlation: null, evaluation: null }

async function fetchProgramBlocks(): Promise<ProgramBlockIndexEntry[]> {
  const data = await nativeFetch<ProgramBlockIndexEntry[]>('/analytics/blocks')
  return data.filter(block => !block.isCurrent).sort((a, b) => b.endDate.localeCompare(a.endDate))
}

export function PastBlocksPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [blocks, setBlocks] = useState<ProgramBlockIndexEntry[] | null>(null)
  const [bundle, setBundle] = useState<FullBlockBundle | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [report, setReport] = useState<AiReportState>(EMPTY_REPORT)
  const reportRequest = useRef(0)
  const { unit } = useWeightUnit()
  const colors = useThemeColors()

  const loadBlocks = useCallback(async () => {
    try {
      setBlocks(await fetchProgramBlocks())
      setError(false)
    } catch { setError(true); setBlocks([]) }
  }, [])

  useEffect(() => {
    let active = true
    fetchProgramBlocks()
      .then(data => { if (active) { setBlocks(data); setError(false) } })
      .catch(() => { if (active) { setError(true); setBlocks([]) } })
    return () => { active = false; reportRequest.current += 1 }
  }, [])

  const open = async (blockKey: string, refresh: boolean) => {
    setBusy(true)
    reportRequest.current += 1
    setError(false)
    setBundle(null)
    setReport(EMPTY_REPORT)
    try {
      setBundle(await nativeFetch<FullBlockBundle>(`/analytics/blocks/${encodeURIComponent(blockKey)}/analysis?refresh=${refresh}`))
      void loadReport(blockKey, false)
    } catch { setError(true) } finally { setBusy(false) }
  }

  const loadReport = async (blockKey: string, refresh: boolean) => {
    const request = ++reportRequest.current
    setReport(previous => ({ ...previous, loading: true, error: null }))
    try {
      const evaluation = await fetchBlockProgramEvaluation(blockKey, refresh, !refresh)
      if (request !== reportRequest.current) return
      setReport({ loading: false, error: null, correlation: null, evaluation: evaluation.cache_miss ? null : evaluation })
    } catch (error) {
      if (request !== reportRequest.current) return
      setReport({ ...EMPTY_REPORT, error: error instanceof Error ? error.message : t('analysis.failedTitle') })
    }
  }

  const exportBlock = async (blockKey: string, format: ExportFormat) => {
    try {
      const result = await runExport({ kind: 'block', blockKey, format })
      if (result.status === 'expired') Alert.alert(t('exports.expired'))
    } catch { Alert.alert(t('exports.failed')) }
  }

  return (
    <View style={{ gap: 12 }} testID="analysis-past-blocks">
      <Card>
        <CardTitle>{t('publicProfile.allBlocks')}</CardTitle>
        {blocks === null ? <ActivityIndicator color={colors.accent} /> : null}
        {error ? <><Muted>{t('analysis.failedTitle')}</Muted><LinkButton label={t('common.retry')} onPress={() => { void loadBlocks() }} /></> : null}
        {blocks?.length === 0 && !error ? <Muted>{t('designer.blocks.none')}</Muted> : null}
        {blocks?.map((block: BlockMetadata) => (
          <View key={block.blockKey} style={{ gap: 5, paddingVertical: 8 }}>
            <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{block.label}</Text>
            <Muted>{block.startDate} – {block.endDate} · W{block.weekStart}–{block.weekEnd} · {block.completedSessions}/{block.totalSessions} {t('analysis.sessions')}</Muted>
            {block.linkedCompetition ? <Muted>{block.linkedCompetition.name} · {block.linkedCompetition.date}</Muted> : null}
            {block.dataQualityFlags?.map(flag => <Text key={flag.code} style={{ color: flag.severity === 'critical' ? colors.destructive : colors.textSecondary }}>{flag.label}</Text>)}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <LinkButton label={t('templates.viewDetail')} onPress={() => { void open(block.blockKey, false) }} disabled={busy} />
              {!readOnly ? <LinkButton label={t('analysis.regenerate')} onPress={() => { void open(block.blockKey, true) }} disabled={busy} /> : null}
            </View>
          </View>
        ))}
      </Card>
      {busy ? <ActivityIndicator color={colors.accent} /> : null}
      {bundle ? <>
        <Card>
          <CardTitle>{bundle.block.label}</CardTitle>
          <Muted>{t('publicProfile.sessionsAnalyzed')}: {bundle.historical.analyticsSummary.sessionsAnalyzed}</Muted>
          <Muted>{t('publicProfile.totalVolume')}: {formatWeightWithUnit(bundle.historical.analyticsSummary.totalVolumeKg, unit)}</Muted>
          {bundle.historical.missingData?.length ? <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{t('analysis.blockQuality')}</Text> : null}
          {bundle.historical.missingData?.map(flag => <Text key={flag.code} style={{ color: flag.severity === 'critical' ? colors.destructive : colors.textSecondary }}>{flag.label}</Text>)}
          {(['squat', 'bench', 'deadlift', 'total'] as const).map(lift => (
            <Muted key={lift}>{lift === 'total' ? t('tools.dots.total') : t(`maxes.${lift}`)}: {formatWeightWithUnit(bundle.historical.startStrength?.[lift], unit)} → {formatWeightWithUnit(bundle.historical.endStrength?.[lift], unit)}</Muted>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(['xlsx', 'markdown', 'pdf'] as const).map(format => <LinkButton key={format} label={t(`exports.format.${format}`)} onPress={() => { void exportBlock(bundle.block.blockKey, format) }} />)}
          </View>
        </Card>
        <BlockStartMaxes key={bundle.block.blockKey} blockKey={bundle.block.blockKey} strength={bundle.historical.startStrength} manual={bundle.historical.manualStartMaxes} readOnly={readOnly} onSaved={() => open(bundle.block.blockKey, true)} />
        <ComplianceCard data={bundle.weekly} sessionsAnalyzed={bundle.weekly.sessions_analyzed} />
        <FatigueCard data={bundle.weekly} />
        <ReadinessCard data={bundle.weekly} />
        <AcwrCard acwr={bundle.weekly.acwr} />
        <AiReportCard state={report} canRefresh={!readOnly} onRefresh={() => { void loadReport(bundle.block.blockKey, true) }} />
      </> : null}
    </View>
  )
}
