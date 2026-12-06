import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useThemeColors } from '@/theme/colors'
import { t } from '@/i18n/strings'
import { Badge, Card, CardTitle, LinkButton, Muted } from './ui'
import type { CorrelationReport, ProgramEvaluationReport } from './types'

export interface AiReportState {
  loading: boolean
  error: string | null
  correlation: CorrelationReport | null
  evaluation: ProgramEvaluationReport | null
}

export function AiReportCard({
  state,
  canRefresh,
  onRefresh,
}: {
  state: AiReportState
  canRefresh: boolean
  onRefresh: () => void
}) {
  const colors = useThemeColors()
  const { correlation, evaluation } = state
  const hasContent = Boolean(correlation || evaluation)
  return (
    <Card testID="analysis-ai-card">
      <View style={styles.rowBetween}>
        <CardTitle>{t('analysis.aiReport')}</CardTitle>
        <LinkButton
          label={state.loading ? t('common.loading') : t('analysis.aiRefresh')}
          testID="analysis-ai-refresh"
          disabled={state.loading || !canRefresh}
          onPress={onRefresh}
        />
      </View>
      {state.error ? (
        <Text style={[styles.bodyText, { color: colors.statusFailed }]}>{state.error}</Text>
      ) : state.loading && !hasContent ? (
        <View style={styles.loaderWrap}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : hasContent ? (
        <>
          {correlation ? (
            <View style={styles.block}>
              <CardTitle>{t('analysis.correlation')}</CardTitle>
              {correlation.generated_at ? (
                <Muted>
                  {correlation.cached
                    ? t('analysis.aiSaved', { date: correlation.generated_at.slice(0, 10) })
                    : t('analysis.aiFresh')}
                </Muted>
              ) : null}
              {correlation.insufficient_data ? (
                <Muted>{correlation.insufficient_data_reason || t('analysis.insufficientData')}</Muted>
              ) : (
                <>
                  {correlation.summary ? <Text style={[styles.bodyText, { color: colors.textSecondary }]}>{correlation.summary}</Text> : null}
                  {correlation.findings.map((finding, index) => (
                    <View key={index} style={styles.finding}>
                      <Text style={[styles.valueText, { color: colors.textPrimary }]}>
                        {finding.exercise} → {finding.lift}
                      </Text>
                      <View style={styles.rowWrap}>
                        <Badge label={finding.correlation_direction} />
                        <Badge label={finding.strength} />
                      </View>
                      <Text style={[styles.bodyText, { color: colors.textSecondary }]}>{finding.reasoning}</Text>
                      {finding.caveat ? <Muted>{finding.caveat}</Muted> : null}
                    </View>
                  ))}
                  {correlation.findings.length === 0 ? (
                    <Muted>{t('analysis.noCorrelations')}</Muted>
                  ) : null}
                </>
              )}
            </View>
          ) : null}
          {evaluation ? (
            <View style={styles.block}>
              <View style={styles.rowBetween}>
                <CardTitle>{t('analysis.programEvaluation')}</CardTitle>
                <Badge
                  label={evaluation.stance}
                  tone={evaluation.stance === 'critical' ? 'danger' : evaluation.stance === 'adjust' ? 'warning' : 'accent'}
                />
              </View>
              {evaluation.insufficient_data ? (
                <Muted>{evaluation.insufficient_data_reason || t('analysis.insufficientData')}</Muted>
              ) : (
                <>
                  {evaluation.summary ? (
                    <Text style={[styles.bodyText, { color: colors.textSecondary }]}>{evaluation.summary}</Text>
                  ) : null}
                  {evaluation.what_is_working.map((item, index) => (
                    <Text key={`working-${index}`} style={[styles.bodyText, { color: colors.statusCompleted }]}>
                      + {item}
                    </Text>
                  ))}
                  {evaluation.what_is_not_working.map((item, index) => (
                    <Text key={`blocked-${index}`} style={[styles.bodyText, { color: colors.statusFailed }]}>
                      − {item}
                    </Text>
                  ))}
                  {evaluation.small_changes.map((item, index) => (
                    <View key={`change-${index}`} style={styles.finding}>
                      <Text style={[styles.valueText, { color: colors.textPrimary }]}>{item.change}</Text>
                      <Muted>
                        {item.priority} · {item.why} · {item.risk}
                      </Muted>
                    </View>
                  ))}
                  {evaluation.conclusion ? (
                    <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{evaluation.conclusion}</Text>
                  ) : null}
                </>
              )}
            </View>
          ) : null}
        </>
      ) : (
        <Muted>{t('analysis.noAiReport')}</Muted>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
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
  block: {
    gap: 6,
  },
  finding: {
    gap: 2,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  valueText: {
    fontSize: 14,
    fontWeight: '700',
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 18,
  },
  loaderWrap: {
    paddingVertical: 24,
    alignItems: 'center',
  },
})
