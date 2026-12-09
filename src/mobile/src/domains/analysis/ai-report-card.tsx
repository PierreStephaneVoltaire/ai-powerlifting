import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useThemeColors } from '@/theme/colors'
import { t } from '@/i18n/strings'
import { AppIcon } from '@/ui/app-icon'
import { Badge, Card, CardTitle, LinkButton, Muted } from './ui'
import type { CorrelationReport, ProgramEvaluationReport } from './types'

export interface AiReportState {
  loading: boolean
  error: string | null
  correlation: CorrelationReport | null
  evaluation: ProgramEvaluationReport | null
}

function cleanMarkdown(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function CollapsibleText({ text, color }: { text: string; color: string }) {
  const colors = useThemeColors()
  const cleaned = cleanMarkdown(text)
  const isLong = cleaned.length > 260
  const [expanded, setExpanded] = useState(false)
  if (!cleaned) return null
  return (
    <View style={{ gap: 4 }}>
      <Text
        style={[styles.bodyText, { color }]}
        numberOfLines={!expanded && isLong ? 4 : undefined}
      >
        {cleaned}
      </Text>
      {isLong ? (
        <Pressable accessibilityRole="button" onPress={() => setExpanded((value) => !value)}>
          <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
            {expanded ? t('common.close') : t('common.continue')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function SectionBlock({
  title,
  count,
  defaultOpen = true,
  children,
}: {
  title: string
  count?: number
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(defaultOpen)
  return (
    <View style={[styles.subCard, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.rowBetween}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <Text style={[styles.subTitle, { color: colors.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
          {count !== undefined ? <Badge label={String(count)} tone="muted" /> : null}
        </View>
        <AppIcon
          ios={open ? 'chevron.up' : 'chevron.down'}
          android={open ? 'expand_less' : 'expand_more'}
          size={13}
          color={colors.textMuted}
        />
      </Pressable>
      {open ? <View style={styles.subBody}>{children}</View> : null}
    </View>
  )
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
        <View style={styles.sections}>
          {evaluation ? (
            <View style={styles.reportGroup}>
              <View style={styles.rowBetween}>
                <Text style={[styles.groupTitle, { color: colors.textPrimary }]}>
                  {t('analysis.programEvaluation')}
                </Text>
                <Badge
                  label={evaluation.stance}
                  tone={evaluation.stance === 'critical' ? 'danger' : evaluation.stance === 'adjust' ? 'warning' : 'accent'}
                />
              </View>
              {evaluation.generated_at ? (
                <Muted>
                  {evaluation.cached
                    ? t('analysis.aiSaved', { date: evaluation.generated_at.slice(0, 10) })
                    : t('analysis.aiFresh')}
                </Muted>
              ) : null}
              {evaluation.insufficient_data ? (
                <Muted>{evaluation.insufficient_data_reason || t('analysis.insufficientData')}</Muted>
              ) : (
                <View style={styles.reportBody}>
                  {evaluation.summary ? (
                    <CollapsibleText text={evaluation.summary} color={colors.textSecondary} />
                  ) : null}

                  {evaluation.what_is_working.length > 0 ? (
                    <SectionBlock title="Working" count={evaluation.what_is_working.length} defaultOpen>
                      {evaluation.what_is_working.map((item, index) => (
                        <View key={`working-${index}`} style={styles.bulletRow}>
                          <Text style={{ color: colors.statusCompleted, fontWeight: '800' }}>+</Text>
                          <Text style={[styles.bulletText, { color: colors.textPrimary }]}>
                            {cleanMarkdown(item)}
                          </Text>
                        </View>
                      ))}
                    </SectionBlock>
                  ) : null}

                  {evaluation.what_is_not_working.length > 0 ? (
                    <SectionBlock title="Needs attention" count={evaluation.what_is_not_working.length} defaultOpen>
                      {evaluation.what_is_not_working.map((item, index) => (
                        <View key={`blocked-${index}`} style={styles.bulletRow}>
                          <Text style={{ color: colors.statusFailed, fontWeight: '800' }}>−</Text>
                          <Text style={[styles.bulletText, { color: colors.textPrimary }]}>
                            {cleanMarkdown(item)}
                          </Text>
                        </View>
                      ))}
                    </SectionBlock>
                  ) : null}

                  {evaluation.small_changes.length > 0 ? (
                    <SectionBlock title="Suggested adjustments" count={evaluation.small_changes.length} defaultOpen={false}>
                      {evaluation.small_changes.map((item, index) => (
                        <View key={`change-${index}`} style={[styles.finding, { borderTopColor: colors.borderSubtle }]}>
                          <View style={styles.rowBetween}>
                            <Text style={[styles.valueText, { color: colors.textPrimary, flex: 1 }]}>
                              {cleanMarkdown(item.change)}
                            </Text>
                            <Badge label={item.priority} tone="accent" />
                          </View>
                          {item.why ? (
                            <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
                              {cleanMarkdown(item.why)}
                            </Text>
                          ) : null}
                          {item.risk ? <Muted>{cleanMarkdown(item.risk)}</Muted> : null}
                        </View>
                      ))}
                    </SectionBlock>
                  ) : null}

                  {evaluation.conclusion ? (
                    <SectionBlock title="Conclusion" defaultOpen={false}>
                      <CollapsibleText text={evaluation.conclusion} color={colors.textPrimary} />
                    </SectionBlock>
                  ) : null}
                </View>
              )}
            </View>
          ) : null}

          {correlation ? (
            <View style={[styles.reportGroup, evaluation ? { paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle } : null]}>
              <Text style={[styles.groupTitle, { color: colors.textPrimary }]}>
                {t('analysis.correlation')}
              </Text>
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
                <View style={styles.reportBody}>
                  {correlation.summary ? (
                    <CollapsibleText text={correlation.summary} color={colors.textSecondary} />
                  ) : null}
                  {correlation.findings.length > 0 ? (
                    <SectionBlock title="Findings" count={correlation.findings.length} defaultOpen={false}>
                      {correlation.findings.map((finding, index) => (
                        <View key={index} style={[styles.finding, { borderTopColor: colors.borderSubtle }]}>
                          <Text style={[styles.valueText, { color: colors.textPrimary }]}>
                            {finding.exercise} → {finding.lift}
                          </Text>
                          <View style={styles.rowWrap}>
                            <Badge label={finding.correlation_direction} tone="accent" />
                            <Badge label={finding.strength} tone="muted" />
                          </View>
                          <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
                            {cleanMarkdown(finding.reasoning)}
                          </Text>
                          {finding.caveat ? <Muted>{cleanMarkdown(finding.caveat)}</Muted> : null}
                        </View>
                      ))}
                    </SectionBlock>
                  ) : (
                    <Muted>{t('analysis.noCorrelations')}</Muted>
                  )}
                </View>
              )}
            </View>
          ) : null}
        </View>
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
  sections: {
    gap: 14,
  },
  reportGroup: {
    gap: 8,
  },
  reportBody: {
    gap: 10,
  },
  groupTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  subCard: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  subTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  subBody: {
    gap: 8,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  finding: {
    gap: 4,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  valueText: {
    fontSize: 13,
    fontWeight: '700',
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 19,
  },
  loaderWrap: {
    paddingVertical: 24,
    alignItems: 'center',
  },
})
