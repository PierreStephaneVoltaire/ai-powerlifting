import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useWeightUnit } from '@/domains/settings'
import { AppIcon } from '@/ui/app-icon'
import { t, type StringKey } from '@/i18n/strings'
import { DASH, formatKg, formatMetricValue, formatNumber, formatPercent, titleCase } from './format'
import { Badge, Card, CardTitle, Muted } from './ui'
import type { AcwrResult, AnalyticsAlert, InsufficientDataResponse, WeeklyAnalysis } from './types'

function isInsufficientData(value: unknown): value is InsufficientDataResponse {
  return !!value && typeof value === 'object' && 'status' in value
}

function fatigueLabelKey(score: number | null): StringKey {
  if (score === null) return 'analysis.fatigueNA'
  if (score >= 0.65) return 'analysis.fatigueVeryHigh'
  if (score >= 0.45) return 'analysis.fatigueHigh'
  if (score >= 0.25) return 'analysis.fatigueModerate'
  return 'analysis.fatigueLow'
}

function readinessZoneLabelKey(zone: string): StringKey {
  if (zone === 'green') return 'analysis.readinessReady'
  if (zone === 'yellow') return 'analysis.readinessCaution'
  if (zone === 'red') return 'analysis.readinessRecovery'
  return 'analysis.readinessUnknown'
}

function asPercent(value: string): string | null {
  if (!/^\d+(\.\d+)?$/.test(value)) return null
  return `${formatNumber(Number(value) * 100, 0)}%`
}

function asRangePercent(value: string): string | null {
  const match = value.match(/^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)$/)
  if (!match) return null
  return `${formatNumber(Number(match[1]) * 100, 0)}–${formatNumber(Number(match[2]) * 100, 0)}%`
}

function formatAlertPart(raw: string): string {
  const separator = raw.includes('=') ? '=' : ':'
  const separatorIndex = raw.indexOf(separator)
  if (separatorIndex === -1) return titleCase(raw)
  const key = raw.slice(0, separatorIndex).trim().replace(/_/g, ' ')
  const value = raw.slice(separatorIndex + 1).trim()
  const normalizedKey = key.toLowerCase().replace(/\s+/g, '_')
  if (normalizedKey === 'narrow') {
    const pct = asPercent(value)
    if (pct) return `Specificity ${pct}`
  }
  if (normalizedKey === 'expected_narrow' || normalizedKey === 'expected narrow') {
    const range = asRangePercent(value)
    if (range) return `Target ${range}`
  }
  if (normalizedKey === 'weeks_to_comp' || normalizedKey === 'weeks to comp') {
    if (/^\d+(\.\d+)?$/.test(value)) return `${formatNumber(Number(value), 0)} wks out`
  }
  const pct = asPercent(value)
  if (pct) return `${titleCase(key)} ${pct}`
  return `${titleCase(key)} ${value.replace(/_/g, ' ')}`
}

function formatAlertDetail(raw: string): string {
  return raw
    .split(/[;,]/)
    .map(part => part.trim().replace(/=+/g, '=').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map(formatAlertPart)
    .join(' · ')
}

function formatAlertLine(alert: AnalyticsAlert): string {
  const detail = alert.raw_detail ? formatAlertDetail(alert.raw_detail) : ''
  const message = alert.message.replace(/=+/g, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  if (!detail) return message
  if (!message) return detail
  return `${message} · ${detail}`
}

export function AlertsStrip({ alerts }: { alerts: AnalyticsAlert[] }) {
  const colors = useThemeColors()
  const [expanded, setExpanded] = useState(false)
  if (alerts.length === 0) return null
  const visible = expanded ? alerts : alerts.slice(0, 2)
  const remaining = alerts.length - visible.length
  return (
    <Card testID="analysis-alerts">
      <View style={styles.rowBetween}>
        <CardTitle>{t('analysis.alerts')}</CardTitle>
        <Badge label={String(alerts.length)} tone="warning" />
      </View>
      {visible.map((alert, index) => {
        const tone = alert.severity === 'warning'
          ? colors.statusFailed
          : alert.severity === 'caution'
            ? colors.statusSkipped
            : colors.accent
        return (
          <View
            key={`${alert.source}-${index}`}
            style={[styles.alertRow, { borderLeftColor: tone }]}
          >
            <Text style={[styles.alertSeverity, { color: tone }]}>
              {titleCase(alert.severity)} · {titleCase(alert.source)}
            </Text>
            <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{formatAlertLine(alert)}</Text>
          </View>
        )
      })}
      {alerts.length > 2 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpanded((value) => !value)}
          style={{ paddingTop: 4 }}
        >
          <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
            {expanded ? t('common.close') : `+${remaining}`}
          </Text>
        </Pressable>
      ) : null}
    </Card>
  )
}

export function E1rmCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const e1rm = data.e1rm
  return (
    <Card testID="analysis-e1rm-card">
      <CardTitle>{t('analysis.e1rm')}</CardTitle>
      {e1rm ? (
        <View style={styles.stack}>
          {([
            ['best', e1rm.best_in_window],
            ['baseline', e1rm.baseline_p90],
            ...(e1rm.prior ? [['prior', e1rm.prior]] as const : []),
          ] as [string, { squat: number | null; bench: number | null; deadlift: number | null }][])
            .map(([label, values]) => (
              <View key={label} style={styles.stack}>
                <Muted>
                  {label === 'best'
                    ? t('analysis.e1rmBest')
                    : label === 'baseline'
                      ? t('analysis.e1rmBaseline')
                      : t('analysis.e1rmPrior')}
                </Muted>
                <View style={styles.tripleRow}>
                  {(['squat', 'bench', 'deadlift'] as const).map((lift) => (
                    <View key={lift} style={styles.tripleCell}>
                      <Muted>{titleCase(lift)}</Muted>
                      <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                        {values[lift] != null ? formatKg(values[lift], unit) : DASH}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          <Muted>{t('analysis.rpeTable', { table: e1rm.rpe_table })}</Muted>
        </View>
      ) : (
        <Muted>{DASH}</Muted>
      )}
    </Card>
  )
}

export function ComplianceCard({ data, sessionsAnalyzed }: { data: WeeklyAnalysis; sessionsAnalyzed: number }) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const compliance = data.compliance
  return (
    <Card testID="analysis-compliance-card">
      <CardTitle>{t('analysis.compliance')}</CardTitle>
      {compliance ? (
        <View style={styles.stack}>
          <View style={styles.tripleRow}>
            <View style={styles.tripleCell}>
              <Muted>{t('analysis.sessions')}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {formatPercent(compliance.pct / 100)}
              </Text>
              <Muted style={tabularNums}>{compliance.completed}/{compliance.planned}</Muted>
            </View>
            <View style={styles.tripleCell}>
              <Muted>{t('analysis.sets')}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {compliance.set_pct != null ? formatPercent(compliance.set_pct / 100) : DASH}
              </Text>
              <Muted style={tabularNums}>
                {compliance.completed_sets ?? DASH}/{compliance.planned_sets ?? DASH}
              </Muted>
            </View>
            <View style={styles.tripleCell}>
              <Muted>{t('analysis.volume')}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {compliance.vol_pct != null ? formatPercent(compliance.vol_pct / 100) : DASH}
              </Text>
              <Muted style={tabularNums}>
                {compliance.completed_volume != null ? formatKg(compliance.completed_volume, unit) : DASH}
              </Muted>
            </View>
          </View>
          <Muted>
            {titleCase(compliance.phase)} · {t('analysis.sessionsAnalyzed', { count: String(sessionsAnalyzed) })}
          </Muted>
        </View>
      ) : (
        <Muted>{t('analysis.noComplianceData')}</Muted>
      )}
    </Card>
  )
}

export function FatigueCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const components = data.fatigue_components
  return (
    <Card testID="analysis-fatigue-card">
      <CardTitle>{t('analysis.fatigue')}</CardTitle>
      <View style={styles.stack}>
        <Text style={[styles.bigValue, { color: colors.textPrimary }, tabularNums]}>
          {data.fatigue_index != null ? formatPercent(data.fatigue_index) : DASH}
        </Text>
        <Muted>{t(fatigueLabelKey(data.fatigue_index))}</Muted>
        {components?.window_mean_fi != null || components?.window_peak_fi != null ? (
          <View style={styles.badgeRow}>
            {components?.window_mean_fi != null ? (
              <Badge label={t('analysis.windowMeanFi', { value: formatPercent(components.window_mean_fi) })} />
            ) : null}
            {components?.window_peak_fi != null ? (
              <Badge label={t('analysis.windowPeakFi', { value: formatPercent(components.window_peak_fi) })} tone="warning" />
            ) : null}
          </View>
        ) : null}
        {components ? (
          <Muted style={tabularNums}>
            {t('analysis.fatigueBreakdown', {
              failures: formatPercent(components.failure_stress ?? null),
              spike: formatPercent(components.acute_spike_stress ?? null),
              rpe: formatPercent(components.rpe_stress ?? null),
              chronic: formatPercent(components.chronic_load_stress ?? null),
              streak: formatPercent(components.overload_streak ?? null),
              intensity: formatPercent(components.intensity_density_stress ?? null),
              strain: formatPercent(components.monotony_stress ?? null),
            })}
          </Muted>
        ) : null}
        {components?.reservoir_dimension_stress ? (
          <View style={styles.rowWrap}>
            {Object.entries(components.reservoir_dimension_stress).map(([dimension, value]) => (
              <Badge
                key={dimension}
                label={`${titleCase(dimension)} ${formatPercent(value)}`}
                tone={value >= 0.75 ? 'danger' : value >= 0.5 ? 'warning' : 'muted'}
              />
            ))}
          </View>
        ) : null}
      </View>
    </Card>
  )
}

export function ReadinessCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const readiness = data.readiness_score
  return (
    <Card testID="analysis-readiness-card">
      <View style={styles.rowBetween}>
        <CardTitle>{t('analysis.readiness')}</CardTitle>
        {readiness ? (
          <Badge
            label={t(readinessZoneLabelKey(readiness.zone))}
            tone={readiness.zone === 'green' ? undefined : readiness.zone === 'yellow' ? 'warning' : 'danger'}
          />
        ) : null}
      </View>
      {readiness ? (
        <View style={styles.stack}>
          <Text style={[styles.bigValue, { color: colors.textPrimary }, tabularNums]}>
            {formatMetricValue(readiness.score)}
          </Text>
          <View style={styles.tripleRow}>
            <View style={styles.tripleCell}>
              <Muted>{t('analysis.training')}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {readiness.training_score != null ? formatMetricValue(readiness.training_score) : DASH}
              </Text>
            </View>
            <View style={styles.tripleCell}>
              <Muted>{t('analysis.external')}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {readiness.external_score != null ? formatMetricValue(readiness.external_score) : DASH}
              </Text>
            </View>
            <View style={styles.tripleCell}>
              <Muted>{t('analysis.confidence')}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {readiness.readiness_confidence != null ? formatPercent(readiness.readiness_confidence) : DASH}
              </Text>
            </View>
          </View>
          <Muted style={tabularNums}>
            {t('analysis.readinessComponents', {
              fatigue: formatPercent(readiness.components.fatigue_norm ?? null),
              rpeDrift: formatPercent(readiness.components.rpe_drift ?? null),
              wellness: formatPercent(readiness.components.wellness ?? null),
              trend: formatPercent(readiness.components.performance_trend ?? null),
              bodyweight: formatPercent(readiness.components.bw_deviation ?? null),
            })}
          </Muted>
        </View>
      ) : (
        <Muted>{DASH}</Muted>
      )}
    </Card>
  )
}

export function AcwrCard({ acwr }: { acwr: WeeklyAnalysis['acwr'] }) {
  const colors = useThemeColors()
  if (!acwr) return null
  if (isInsufficientData(acwr)) {
    return (
      <Card testID="analysis-acwr-card">
        <CardTitle>{t('analysis.acwr')}</CardTitle>
        <Muted>{acwr.reason || t('analysis.insufficientData')}</Muted>
      </Card>
    )
  }
  const result = acwr as AcwrResult
  return (
    <Card testID="analysis-acwr-card">
      <View style={styles.rowBetween}>
        <CardTitle>{t('analysis.acwr')}</CardTitle>
        <Badge label={result.composite != null ? result.composite.toFixed(2) : DASH} tone="accent" />
      </View>
      <Muted>
        {t('analysis.acwrComposite', {
          label: result.composite_label ?? titleCase(result.composite_zone),
        })}
      </Muted>
      {Object.entries(result.dimensions).map(([dimension, detail]) => (
        <View key={dimension} style={styles.dimensionRow}>
          <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{titleCase(dimension)}</Text>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {detail.value != null ? detail.value.toFixed(2) : DASH}
          </Text>
          <Muted style={tabularNums}>
            {titleCase(detail.zone)}
            {detail.acute != null && detail.chronic != null
              ? ` · ${formatNumber(detail.acute, 0)}/${formatNumber(detail.chronic, 0)}`
              : ''}
          </Muted>
        </View>
      ))}
    </Card>
  )
}

export function IntensityDistributionCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const distribution = data.ri_distribution
  if (!distribution) return null
  return (
    <Card testID="analysis-ri-card">
      <CardTitle>{t('analysis.intensityDistribution')}</CardTitle>
      <View style={styles.tripleRow}>
        {(['heavy', 'moderate', 'light'] as const).map((bucket) => {
          const info = distribution.overall[bucket]
          return (
            <View key={bucket} style={styles.tripleCell}>
              <Muted>{titleCase(bucket)}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {info ? `${formatNumber(info.pct, 0)}%` : DASH}
              </Text>
              <Muted style={tabularNums}>{info ? `${info.count}` : DASH}</Muted>
            </View>
          )
        })}
      </View>
      {Object.entries(distribution.per_lift).map(([lift, buckets]) => (
        <View key={lift} style={styles.dimensionRow}>
          <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{titleCase(lift)}</Text>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {buckets.heavy ? `${formatNumber(buckets.heavy.pct, 0)}%` : DASH}
          </Text>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {buckets.moderate ? `${formatNumber(buckets.moderate.pct, 0)}%` : DASH}
          </Text>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {buckets.light ? `${formatNumber(buckets.light.pct, 0)}%` : DASH}
          </Text>
        </View>
      ))}
    </Card>
  )
}

export function ProjectionsCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const projections = data.projections.filter((projection) => projection && typeof projection === 'object')
  return (
    <Card testID="analysis-projections-card">
      <View style={styles.rowBetween}>
        <CardTitle>{t('analysis.projectedTotal')}</CardTitle>
        {data.projection_calibration?.calibrated ? (
          <Badge label={t('analysis.calibrated', { meets: String(data.projection_calibration.meets) })} />
        ) : null}
      </View>
      {projections.length > 0 ? (
        projections.map((projection, index) => (
          <View key={index} style={styles.stack}>
            <Text style={[styles.valueText, { color: colors.textPrimary }]}>
              {projection.comp_name || t('analysis.projectedTotal')}
            </Text>
            <Text style={[styles.bigValue, { color: colors.textPrimary }, tabularNums]}>
              {formatKg(projection.total || 0, unit)}
            </Text>
            {projection.uncertainty_low != null && projection.uncertainty_high != null ? (
              <Muted style={tabularNums}>
                {t('analysis.range', {
                  low: formatKg(projection.uncertainty_low, unit),
                  high: formatKg(projection.uncertainty_high, unit),
                })}
              </Muted>
            ) : null}
            <Muted style={tabularNums}>
              {t('analysis.confidenceValue', { value: formatPercent(projection.confidence ?? null) })}
              {typeof projection.weeks_to_comp === 'number'
                ? ` · ${formatNumber(projection.weeks_to_comp, 1)} ${t('analysis.weeksOut')}`
                : ''}
            </Muted>
          </View>
        ))
      ) : (
        <Muted>{data.projection_reason || t('analysis.noCompetitionDate')}</Muted>
      )}
    </Card>
  )
}

export function CurrentMaxesCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const maxes = data.current_maxes
  if (!maxes) return null
  return (
    <Card testID="analysis-current-maxes-card">
      <CardTitle>{t('analysis.currentMaxes')}</CardTitle>
      <View style={styles.tripleRow}>
        {(['squat', 'bench', 'deadlift'] as const).map((lift) => (
          <View key={lift} style={styles.tripleCell}>
            <Muted>{titleCase(lift)}</Muted>
            <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
              {maxes[lift] != null ? formatKg(maxes[lift], unit) : DASH}
            </Text>
          </View>
        ))}
      </View>
      {maxes.method ? <Muted>{maxes.method}</Muted> : null}
    </Card>
  )
}

export function EstimatedDotsCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  if (data.estimated_dots == null) return null
  return (
    <Card testID="analysis-estimated-dots-card">
      <View style={styles.rowBetween}>
        <CardTitle>{t('analysis.estimatedDots')}</CardTitle>
        <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
          {formatMetricValue(data.estimated_dots)}
        </Text>
      </View>
      {data.estimated_dots_reason ? <Muted>{data.estimated_dots_reason}</Muted> : null}
    </Card>
  )
}

export function BanisterCard({ data }: { data: WeeklyAnalysis }) {
  const colors = useThemeColors()
  const banister = data.banister
  if (!banister || isInsufficientData(banister)) return null
  return (
    <Card testID="analysis-banister-card">
      <CardTitle>{t('analysis.fitnessForm')}</CardTitle>
      <View style={styles.tripleRow}>
        <View style={styles.tripleCell}>
          <Muted>{t('analysis.ctl')}</Muted>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {formatMetricValue(banister.ctl_today)}
          </Text>
        </View>
        <View style={styles.tripleCell}>
          <Muted>{t('analysis.atl')}</Muted>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {formatMetricValue(banister.atl_today)}
          </Text>
        </View>
        <View style={styles.tripleCell}>
          <Muted>{t('analysis.tsb')}</Muted>
          <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
            {formatMetricValue(banister.tsb_today)}
          </Text>
        </View>
      </View>
      <Muted>{banister.tsb_label}</Muted>
    </Card>
  )
}

export function FlagsCard({ flags }: { flags: string[] }) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(false)
  if (flags.length === 0) return null
  return (
    <Card testID="analysis-flags">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.rowBetween}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <CardTitle>{t('analysis.flags')}</CardTitle>
          <Badge label={String(flags.length)} tone="muted" />
        </View>
        <AppIcon
          ios={open ? 'chevron.up' : 'chevron.down'}
          android={open ? 'expand_less' : 'expand_more'}
          size={14}
          color={colors.textMuted}
        />
      </Pressable>
      {open ? (
        <View style={styles.rowWrap}>
          {flags.map((flag, index) => (
            <Badge key={`${flag}-${index}`} label={titleCase(flag)} tone="muted" />
          ))}
        </View>
      ) : null}
    </Card>
  )
}

const styles = StyleSheet.create({
  stack: {
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tripleRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tripleCell: {
    flex: 1,
    gap: 2,
  },
  valueText: {
    fontSize: 15,
    fontWeight: '700',
  },
  bigValue: {
    fontSize: 28,
    fontWeight: '700',
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 18,
  },
  badgeRow: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    flexWrap: 'wrap',
    gap: 8,
  },
  alertRow: {
    borderLeftWidth: 3,
    paddingLeft: 10,
    gap: 2,
  },
  alertSeverity: {
    fontSize: 11,
    fontWeight: '700',
  },
  dimensionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 3,
  },
})
