import type { AiTemplateEvaluation, Template } from '@powerlifting/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { router } from 'expo-router'
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { ApiError } from '@/api/http'
import {
  deleteTemplate,
  evaluateTemplate,
  fetchTemplate,
  publishTemplate,
  unpublishTemplate,
} from './templates-api'
import {
  ActionButton,
  Badge,
  Banner,
  EmptyBlock,
  ErrorBlock,
  LoadingBlock,
  MetaRow,
  SCREEN_RADIUS,
  SectionHeading,
  cardStyle,
} from './templates-ui'
import { ApplyTemplateSheet } from './template-apply-sheet'
import { TemplateMuscleWorkload } from './template-muscle-workload'
import { templateDayIndex, templateLoadSummary, templatePrescription } from './templates-model'
function formatMetaDate(value: string | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString()
}

function evaluationContext(template: Template | null): string {
  return template?.meta.ai_evaluation_context ?? template?.meta.program_context ?? ''
}

export function TemplateDetailView({ sk }: { sk?: string }) {
  const colors = useThemeColors()
  const [template, setTemplate] = useState<Template | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [busy, setBusy] = useState<'publish' | 'delete' | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const [evaluationError, setEvaluationError] = useState<string | null>(null)
  const [applyOpen, setApplyOpen] = useState(false)
  const evaluateController = useRef<AbortController | null>(null)
  const activeRef = useRef(true)

  useEffect(() => () => {
    activeRef.current = false
    evaluateController.current?.abort()
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!sk) {
        setLoading(false)
        setTemplate(null)
        setLoadError(t('templates.missingKey'))
        return
      }
      setLoading(true)
      setLoadError(null)
      try {
        const loaded = await fetchTemplate(sk)
        if (!active) return
        setTemplate(loaded)
      } catch (error) {
        if (!active) return
        setTemplate(null)
        setLoadError(
          error instanceof ApiError && error.status === 404 ? t('templates.notFound') : t('templates.loadError'),
        )
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [sk, reloadToken])

  const refresh = useCallback(() => {
    setReloadToken(token => token + 1)
  }, [])

  const resolvedSk = template?.sk ?? sk
  const canEdit = template?.is_owner === true && Boolean(resolvedSk)
  const evaluation = template?.meta.ai_evaluation ?? null

  const handleEvaluate = useCallback(async () => {
    if (!resolvedSk || evaluating) return
    evaluateController.current?.abort()
    const controller = new AbortController()
    evaluateController.current = controller
    setEvaluating(true)
    setEvaluationError(null)
    try {
      await evaluateTemplate(resolvedSk, evaluationContext(template), controller.signal)
      if (!activeRef.current || controller.signal.aborted) return
      setReloadToken(token => token + 1)
    } catch (error) {
      if (!activeRef.current || controller.signal.aborted) return
      setEvaluationError(
        error instanceof Error && error.message ? error.message : t('templates.evaluationFailed'),
      )
    } finally {
      if (activeRef.current && evaluateController.current === controller) {
        evaluateController.current = null
        setEvaluating(false)
      }
    }
  }, [evaluating, resolvedSk, template])

  const handlePublishToggle = useCallback(async () => {
    if (!resolvedSk || !canEdit || busy) return
    setBusy('publish')
    try {
      if (template?.meta.published === false) {
        await publishTemplate(resolvedSk)
      } else {
        await unpublishTemplate(resolvedSk)
      }
      refresh()
    } catch {
      if (activeRef.current) Alert.alert(t('templates.publishFailed'))
    } finally {
      if (activeRef.current) setBusy(null)
    }
  }, [busy, canEdit, refresh, resolvedSk, template])

  const handleDelete = useCallback(() => {
    if (!resolvedSk || busy) return
    Alert.alert(t('templates.deleteTitle'), t('templates.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusy('delete')
            try {
              await deleteTemplate(resolvedSk)
              if (activeRef.current) router.replace('/designer/templates')
            } catch {
              if (activeRef.current) Alert.alert(t('templates.deleteFailed'))
            } finally {
              if (activeRef.current) setBusy(null)
            }
          })()
        },
      },
    ])
  }, [busy, resolvedSk])

  const handleApplied = useCallback(() => {
    setApplyOpen(false)
    router.push('/designer/sessions')
  }, [])

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <LoadingBlock />
      </View>
    )
  }

  if (!template || !resolvedSk) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ErrorBlock message={loadError ?? t('templates.notFound')} onRetry={sk ? refresh : undefined} />
        <ActionButton label={t('templates.backToLibrary')} testID="template-detail-back" onPress={() => router.back()} />
      </View>
    )
  }

  const weeks = Array.from(new Set(template.sessions.map(session => session.week_number || 0))).sort((a, b) => a - b)

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ScrollView contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
        <View testID="template-detail-view" style={styles.container}>
          <View style={styles.headerRow}>
            <View style={styles.headerMain}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{template.meta.name}</Text>
              <View style={styles.badgeRow}>
                {template.meta.published === false ? <Badge label={t('templates.badgeDraft')} tone="warning" testID="template-detail-badge-draft" /> : null}
                {template.meta.archived ? <Badge label={t('templates.badgeArchived')} testID="template-detail-badge-archived" /> : null}
              </View>
            </View>
          </View>
          <Text style={[styles.subtitle, { color: colors.textSecondary }, tabularNums]}>
            {t('templates.weeksDaysMeta', { weeks: template.meta.estimated_weeks, days: template.meta.days_per_week })}
          </Text>
          {template.meta.description ? (
            <Text style={[styles.description, { color: colors.textSecondary }]}>{template.meta.description}</Text>
          ) : null}

          <View style={styles.actions}>
            <ActionButton
              label={t('templates.applyButton')}
              testID="template-detail-apply"
              prominent
              onPress={() => setApplyOpen(true)}
            />
            {canEdit ? (
              <ActionButton
                label={t('common.edit')}
                testID="template-detail-edit"
                onPress={() => router.push({ pathname: '/designer/templates/[sk]/edit', params: { sk: resolvedSk } })}
              />
            ) : null}
            {canEdit ? (
              <ActionButton
                label={template.meta.published === false ? t('templates.publish') : t('templates.unpublish')}
                testID="template-detail-publish"
                busy={busy === 'publish'}
                disabled={busy != null}
                onPress={() => {
                  void handlePublishToggle()
                }}
              />
            ) : null}
            {canEdit ? (
              <ActionButton
                label={t('common.delete')}
                testID="template-detail-delete"
                destructive
                busy={busy === 'delete'}
                disabled={busy != null}
                onPress={handleDelete}
              />
            ) : null}
          </View>

          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-detail-sessions">
            <SectionHeading title={t('templates.sessionsHeading')} />
            {weeks.length === 0 ? (
              <EmptyBlock message={t('templates.noSessions')} />
            ) : (
              weeks.map(week => {
                const weekSessions = template.sessions
                  .filter(session => session.week_number === week)
                  .sort((a, b) => templateDayIndex(a.day_of_week) - templateDayIndex(b.day_of_week))
                return (
                  <View key={week} style={styles.weekGroup}>
                    <Text style={[styles.weekHeading, { color: colors.textSecondary }, tabularNums]}>
                      {t('templates.weekLabel', { week })}
                    </Text>
                    {weekSessions.map((session, sessionIndex) => (
                      <View
                        key={session.id || `${week}-${sessionIndex}`}
                        style={[cardStyle(colors), styles.sessionCard]}
                        testID={`template-detail-session-${week}-${sessionIndex}`}
                      >
                        <Text style={[styles.sessionTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                          {`${session.day_of_week}${session.label ? ` · ${session.label}` : ''}`}
                        </Text>
                        {session.exercises.map((exercise, exerciseIndex) => (
                          <View key={`${session.id}-${exerciseIndex}`} style={styles.exerciseRow}>
                            <View style={styles.exerciseMain}>
                              <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                                {exercise.name}
                              </Text>
                              <Text style={[styles.exerciseMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                                {templateLoadDetail(exercise)}
                              </Text>
                            </View>
                            <Badge label={exercise.load_type} tone="neutral" />
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                )
              })
            )}
          </View>

          <EvaluationPanel
            evaluation={evaluation}
            evaluating={evaluating}
            error={evaluationError}
            canEvaluate={canEdit}
            onEvaluate={() => {
              void handleEvaluate()
            }}
          />

          <TemplateMuscleWorkload template={template} />

          {template.phases.length > 0 ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-detail-phases">
              <SectionHeading title={t('templates.phasesHeading')} />
              {template.phases
                .slice()
                .sort((a, b) => a.week_start - b.week_start)
                .map((phase, index) => (
                  <View key={`${phase.name}-${index}`} style={styles.phaseRow} testID={`template-detail-phase-${index}`}>
                    <Text style={[styles.phaseName, { color: colors.textPrimary }]} numberOfLines={1}>
                      {phase.name}
                    </Text>
                    <Text style={[styles.phaseMeta, { color: colors.textSecondary }, tabularNums]}>
                      {t('templates.phaseWeekRange', { start: phase.week_start, end: phase.week_end })}
                      {phase.target_rpe_min != null && phase.target_rpe_max != null
                        ? ` · RPE ${phase.target_rpe_min}-${phase.target_rpe_max}`
                        : ''}
                    </Text>
                    {phase.intent ? (
                      <Text style={[styles.phaseIntent, { color: colors.textMuted }]}>{phase.intent}</Text>
                    ) : null}
                  </View>
                ))}
            </View>
          ) : null}
          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-detail-meta">
            <SectionHeading title={t('templates.metaHeading')} />
            {template.meta.author ? <MetaRow label={t('templates.authorMetaLabel')} value={template.meta.author} /> : null}
            {template.meta.source_filename ? (
              <MetaRow label={t('templates.sourceFileLabel')} value={template.meta.source_filename} />
            ) : null}
            {template.meta.created_at ? (
              <MetaRow label={t('templates.createdLabel')} value={formatMetaDate(template.meta.created_at)} />
            ) : null}
            {template.meta.updated_at ? (
              <MetaRow label={t('templates.updatedLabel')} value={formatMetaDate(template.meta.updated_at)} />
            ) : null}
            {template.meta.import_job_id ? (
              <MetaRow label={t('templates.importJobLabel')} value={template.meta.import_job_id} />
            ) : null}
            {template.meta.derived_from_template_sk ? (
              <MetaRow label={t('templates.derivedFromLabel')} value={template.meta.derived_from_template_sk} />
            ) : null}
          </View>

        </View>
      </ScrollView>

      <ApplyTemplateSheet
        open={applyOpen}
        sk={resolvedSk}
        onClose={() => setApplyOpen(false)}
        onApplied={handleApplied}
      />
    </View>
  )
}

function templateLoadDetail(exercise: Template['sessions'][number]['exercises'][number]): string {
  const prescription = templatePrescription(exercise)
  const load = templateLoadSummary(exercise)
  return load ? `${prescription} · ${load}` : prescription
}

function EvaluationPanel({
  evaluation,
  evaluating,
  error,
  canEvaluate,
  onEvaluate,
}: {
  evaluation: AiTemplateEvaluation | null
  evaluating: boolean
  error: string | null
  canEvaluate: boolean
  onEvaluate: () => void
}) {
  const colors = useThemeColors()
  if (!evaluation && !evaluating && !error) {
    return (
      <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-detail-evaluation">
        <SectionHeading title={t('templates.evaluationHeading')} />
        <Text style={[styles.description, { color: colors.textSecondary }]}>{t('templates.noEvaluation')}</Text>
        {error ? <Banner message={error} testID="template-evaluation-error" /> : null}
        <ActionButton
          label={t('templates.generateEvaluation')}
          testID="template-evaluate"
          prominent
          disabled={!canEvaluate || evaluating}
          onPress={onEvaluate}
        />
      </View>
    )
  }
  return (
    <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-detail-evaluation">
      <SectionHeading title={t('templates.evaluationHeading')} />
      {evaluating ? <LoadingBlock label={t('templates.evaluating')} /> : null}
      {error ? <Banner message={error} testID="template-evaluation-error" /> : null}
      {evaluation ? (
        <View style={styles.evaluationBody}>
          <View style={styles.badgeRow}>
            <Badge
              label={evaluation.stance || 'N/A'}
              tone={evaluation.stance === 'Recommended' ? 'success' : 'warning'}
              testID="template-evaluation-stance"
            />
          </View>
          {evaluation.summary ? (
            <Text style={[styles.description, { color: colors.textSecondary }]}>{evaluation.summary}</Text>
          ) : null}
          {evaluation.strengths?.length ? (
            <View style={styles.evaluationColumn}>
              <Text style={[styles.evaluationColumnTitle, { color: colors.statusCompleted }]}>
                {t('templates.evaluationStrengths')}
              </Text>
              {evaluation.strengths.map((item, index) => (
                <Text key={`strength-${index}`} style={[styles.evaluationItem, { color: colors.textSecondary }]}>
                  {`• ${item}`}
                </Text>
              ))}
            </View>
          ) : null}
          {evaluation.weaknesses?.length ? (
            <View style={styles.evaluationColumn}>
              <Text style={[styles.evaluationColumnTitle, { color: colors.statusFailed }]}>
                {t('templates.evaluationWeaknesses')}
              </Text>
              {evaluation.weaknesses.map((item, index) => (
                <Text key={`weakness-${index}`} style={[styles.evaluationItem, { color: colors.textSecondary }]}>
                  {`• ${item}`}
                </Text>
              ))}
            </View>
          ) : null}
          {evaluation.suggestions?.length ? (
            <View style={styles.evaluationColumn}>
              <Text style={[styles.evaluationColumnTitle, { color: colors.accent }]}>
                {t('templates.evaluationSuggestions')}
              </Text>
              {evaluation.suggestions.map((item, index) => (
                <Text key={`suggestion-${index}`} style={[styles.evaluationItem, { color: colors.textSecondary }]}>
                  {`• ${item.rationale}`}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      <ActionButton
        label={evaluation ? t('templates.reevaluate') : t('templates.generateEvaluation')}
        testID="template-evaluate"
        busy={evaluating}
        disabled={!canEvaluate || evaluating}
        onPress={onEvaluate}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  body: {
    padding: 16,
    paddingBottom: 40,
  },
  container: {
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerMain: {
    flex: 1,
    gap: 6,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 28,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  weekGroup: {
    gap: 8,
  },
  weekHeading: {
    fontSize: 15,
    fontWeight: '700',
  },
  sessionCard: {
    gap: 6,
  },
  sessionTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  exerciseMain: {
    flex: 1,
    gap: 2,
  },
  exerciseName: {
    fontSize: 14,
    fontWeight: '500',
  },
  exerciseMeta: {
    fontSize: 12,
    lineHeight: 17,
  },
  phaseRow: {
    gap: 2,
  },
  phaseName: {
    fontSize: 15,
    fontWeight: '600',
  },
  phaseMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  phaseIntent: {
    fontSize: 13,
    lineHeight: 18,
  },
  evaluationBody: {
    gap: 10,
  },
  evaluationColumn: {
    gap: 4,
  },
  evaluationColumnTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  evaluationItem: {
    fontSize: 13,
    lineHeight: 18,
  },
})
