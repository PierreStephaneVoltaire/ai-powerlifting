import type { ExerciseCategory, ImportPending, ImportType, MergeStrategy } from '@powerlifting/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { applyImport, fetchPendingImport, uploadImport } from './import-api'
import { ActionButton, Badge, Banner, EmptyBlock, LoadingBlock, NumericField, SCREEN_RADIUS, SectionHeading, cardStyle } from '@/domains/templates/templates-ui'
import { isValidIsoDate } from '@/domains/templates/templates-model'
type WizardStep = 'upload' | 'classify' | 'glossary' | 'autoAdds' | 'preview' | 'apply' | 'done'

const STEPS: readonly WizardStep[] = ['upload', 'classify', 'glossary', 'autoAdds', 'preview', 'apply']

const MERGE_STRATEGIES: readonly MergeStrategy[] = ['append', 'overwrite_future', 'selective']

const CLASSIFICATIONS: readonly ImportType[] = ['template', 'session_import']

interface AutoAddDraft {
  name: string
  category: ExerciseCategory
  confirmed: boolean
}

function mergeStrategyLabel(strategy: MergeStrategy): string {
  switch (strategy) {
    case 'overwrite_future':
      return t('imports.mergeOverwrite')
    case 'selective':
      return t('imports.mergeSelective')
    default:
      return t('imports.mergeAppend')
  }
}

function stepLabel(step: WizardStep): string {
  switch (step) {
    case 'classify':
      return t('imports.stepClassify')
    case 'glossary':
      return t('imports.stepGlossary')
    case 'autoAdds':
      return t('imports.stepAutoAdds')
    case 'preview':
      return t('imports.stepPreview')
    case 'apply':
      return t('imports.stepApply')
    default:
      return t('imports.stepUpload')
  }
}

function uniqueExercises(
  pending: ImportPending,
): { name: string; glossary_id?: string; fuzzy_match?: boolean }[] {
  const sessions = (pending.ai_parse_result?.sessions ?? []) as Record<string, unknown>[]
  const seen = new Set<string>()
  const out: { name: string; glossary_id?: string; fuzzy_match?: boolean }[] = []
  for (const session of sessions) {
    const exercises = (session.exercises ?? []) as Record<string, unknown>[]
    for (const exercise of exercises) {
      if (typeof exercise?.name === 'string' && !seen.has(exercise.name)) {
        seen.add(exercise.name)
        out.push({
          name: exercise.name,
          glossary_id: typeof exercise.glossary_id === 'string' ? exercise.glossary_id : undefined,
          fuzzy_match: typeof exercise.fuzzy_match === 'boolean' ? exercise.fuzzy_match : undefined,
        })
      }
    }
  }
  return out
}

function autoAddDrafts(pending: ImportPending | null): AutoAddDraft[] {
  const resolution = (pending as { glossary_resolution?: { auto_added?: unknown } } | null)?.glossary_resolution
  const names = Array.isArray(resolution?.auto_added) ? (resolution?.auto_added as unknown[]).filter((name): name is string => typeof name === 'string') : []
  return names.map(name => ({ name, category: 'back', confirmed: true }))
}

export function ImportWizardView({ importId: initialImportId }: { importId?: string }) {
  const colors = useThemeColors()
  const [step, setStep] = useState<WizardStep>('upload')
  const [importType, setImportType] = useState<ImportType>('template')
  const [instructions, setInstructions] = useState('')
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null)
  const [importId, setImportId] = useState<string | null>(initialImportId ?? null)
  const [pending, setPending] = useState<ImportPending | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [classificationOverride, setClassificationOverride] = useState<ImportType | null>(null)
  const [glossaryOverrides, setGlossaryOverrides] = useState<Record<string, string>>({})
  const [autoAdds, setAutoAdds] = useState<AutoAddDraft[]>([])
  const [mergeStrategy, setMergeStrategy] = useState<MergeStrategy>('append')
  const [startDate, setStartDate] = useState('')
  const [conflicts, setConflicts] = useState<Record<string, 'skip' | 'overwrite' | 'merge'>>({})
  const [, setApplied] = useState(false)
  const activeRef = useRef(true)

  useEffect(() => () => {
    activeRef.current = false
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!initialImportId) return
      setLoading(true)
      setError(null)
      try {
        const loaded = await fetchPendingImport(initialImportId)
        if (!active || !activeRef.current) return
        setPending(loaded)
        setImportId(loaded.import_id)
        setMergeStrategy(loaded.merge_strategy ?? 'append')
        setAutoAdds(autoAddDrafts(loaded))
        setStep(loaded.status === 'awaiting_review' ? 'classify' : 'preview')
      } catch (err) {
        if (!active || !activeRef.current) return
        setError(err instanceof Error && err.message ? err.message : t('imports.loadFailed'))
      } finally {
        if (active && activeRef.current) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [initialImportId])

  const pickFile = useCallback(async () => {
    setError(null)
    try {
      const { getDocumentAsync } = await import('expo-document-picker')
      const result = await getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
        ],
        copyToCacheDirectory: true,
      })
      if (result.canceled || !result.assets || result.assets.length === 0) return
      const asset = result.assets[0]
      setFile({ uri: asset.uri, name: asset.name })
    } catch {
      if (activeRef.current) setError(t('imports.chooseFailed'))
    }
  }, [])

  const handleUpload = useCallback(async () => {
    if (!file || loading) return
    setLoading(true)
    setError(null)
    try {
      const result = await uploadImport(file.uri, file.name, importType, instructions)
      if (!activeRef.current) return
      setImportId(result.import_id)
      setClassificationOverride(null)
      setGlossaryOverrides({})
      setAutoAdds([])
      setStep('classify')
      const loaded = await fetchPendingImport(result.import_id)
      if (!activeRef.current) return
      setPending(loaded)
      setMergeStrategy(loaded.merge_strategy ?? 'append')
      setAutoAdds(autoAddDrafts(loaded))
    } catch (err) {
      if (activeRef.current) {
        setError(err instanceof Error && err.message ? err.message : t('imports.uploadFailed'))
      }
    } finally {
      if (activeRef.current) setLoading(false)
    }
  }, [file, importType, instructions, loading])

  const handleApply = useCallback(async () => {
    if (!importId || loading) return
    if (startDate.trim() && !isValidIsoDate(startDate.trim())) {
      setError(t('imports.invalidDate'))
      return
    }
    setLoading(true)
    setError(null)
    try {
      const conflictResolutions = Object.entries(conflicts).map(([session_date, action]) => ({ session_date, action }))
      const confirmed = autoAdds.filter(draft => draft.confirmed).map(draft => ({ name: draft.name, category: draft.category }))
      await applyImport(importId, {
        merge_strategy: mergeStrategy,
        ...(conflictResolutions.length > 0 ? { conflict_resolutions: conflictResolutions } : {}),
        ...(startDate.trim() ? { start_date: startDate.trim() } : {}),
        ...(classificationOverride ? { classification_override: classificationOverride } : {}),
        ...(Object.keys(glossaryOverrides).length > 0 ? { glossary_overrides: glossaryOverrides } : {}),
        ...(confirmed.length > 0 ? { confirmed_auto_adds: confirmed } : {}),
      })
      if (!activeRef.current) return
      setApplied(true)
      setStep('done')
    } catch (err) {
      if (activeRef.current) {
        setError(err instanceof Error && err.message ? err.message : t('imports.applyFailed'))
      }
    } finally {
      if (activeRef.current) setLoading(false)
    }
  }, [autoAdds, classificationOverride, conflicts, glossaryOverrides, importId, loading, mergeStrategy, startDate])

  const reset = useCallback(() => {
    setStep('upload')
    setInstructions('')
    setFile(null)
    setImportId(null)
    setPending(null)
    setClassificationOverride(null)
    setGlossaryOverrides({})
    setAutoAdds([])
    setMergeStrategy('append')
    setStartDate('')
    setConflicts({})
    setApplied(false)
    setError(null)
  }, [])

  const classification = classificationOverride ?? pending?.classification ?? importType
  const exercises = pending ? uniqueExercises(pending) : []
  const warnings = pending?.ai_parse_result?.warnings ?? []
  const sessionDates = (pending?.ai_parse_result?.sessions ?? [])
    .map(session => (typeof session?.date === 'string' ? session.date : null))
    .filter((value): value is string => value != null)

  if (loading && step === 'upload' && !pending) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <LoadingBlock />
      </View>
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ScrollView contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
        <View testID="import-wizard-view" style={styles.container}>
          <SectionHeading title={t('imports.title')} testID="import-wizard-heading" />
          <View style={styles.stepsRow}>
            {STEPS.map((item, index) => {
              const currentIndex = STEPS.indexOf(step === 'done' ? 'apply' : step)
              const state = step === 'done' || index < currentIndex ? 'done' : index === currentIndex ? 'active' : 'todo'
              return (
                <View key={item} style={styles.stepItem} testID={`import-step-${item}`}>
                  <Badge
                    label={`${index + 1}`}
                    tone={state === 'active' ? 'accent' : state === 'done' ? 'success' : 'neutral'}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      color: state === 'todo' ? colors.textMuted : colors.textSecondary,
                      fontSize: 11,
                      fontWeight: '600',
                    }}
                  >
                    {stepLabel(item)}
                  </Text>
                </View>
              )
            })}
          </View>
          {error ? <Banner message={error} testID="import-wizard-error" /> : null}

          {step === 'upload' ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-step-upload-card">
              <SectionHeading title={t('imports.stepUpload')} />
              <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('imports.importAsHint')}</Text>
              <View style={styles.chipRow}>
                {CLASSIFICATIONS.map(option => {
                  const active = importType === option
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      testID={`import-type-${option}`}
                      onPress={() => setImportType(option)}
                      style={({ pressed }) => [
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accent : colors.bgElevated,
                          borderColor: colors.borderSubtle,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? colors.onAccent : colors.textSecondary,
                          fontSize: 13,
                          fontWeight: '600',
                        }}
                      >
                        {option === 'template' ? t('imports.templateBadge') : t('imports.sessionBadge')}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
              <NumericField
                label={t('imports.instructionsLabel')}
                value={instructions}
                onChange={value => setInstructions(value.slice(0, 4000))}
                testID="import-instructions"
                multiline
                numberOfLines={4}
                disabled={loading}
              />
              <ActionButton
                label={file ? file.name : t('imports.chooseFile')}
                testID="import-choose-file"
                onPress={() => {
                  void pickFile()
                }}
                disabled={loading}
              />
              <ActionButton
                label={loading ? t('common.saving') : t('imports.uploadButton')}
                testID="import-upload"
                prominent
                busy={loading}
                disabled={!file || loading}
                onPress={() => {
                  void handleUpload()
                }}
              />
            </View>
          ) : null}

          {step === 'classify' && pending ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-step-classify-card">
              <SectionHeading title={t('imports.detectedTitle')} />
              <Badge
                label={classification === 'template' ? t('imports.templateBadge') : t('imports.sessionBadge')}
                tone={classification === 'template' ? 'accent' : 'success'}
                testID="import-classification-badge"
              />
              <Text style={[styles.helper, { color: colors.textSecondary }]}>
                {classification === 'template' ? t('imports.templateHint') : t('imports.sessionHint')}
              </Text>
              {pending.classification === 'ambiguous' ? (
                <Text style={[styles.helper, { color: colors.statusSkipped }]}>{t('imports.ambiguousHint')}</Text>
              ) : null}
              <View style={styles.chipRow}>
                {CLASSIFICATIONS.map(option => {
                  const active = classification === option
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      testID={`import-override-${option}`}
                      onPress={() => setClassificationOverride(option)}
                      style={({ pressed }) => [
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accent : colors.bgElevated,
                          borderColor: colors.borderSubtle,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? colors.onAccent : colors.textSecondary,
                          fontSize: 13,
                          fontWeight: '600',
                        }}
                      >
                        {option === 'template' ? t('imports.templateBadge') : t('imports.sessionBadge')}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
              {warnings.length > 0 ? (
                <View style={styles.warningList}>
                  {warnings.map((warning, index) => (
                    <Banner
                      key={`${warning.type}-${index}`}
                      message={`${warning.type}: ${warning.message}`}
                      tone="warning"
                      testID={`import-warning-${index}`}
                    />
                  ))}
                </View>
              ) : null}
              <View style={styles.navRow}>
                <ActionButton label={t('common.back')} testID="import-classify-back" onPress={() => setStep('upload')} />
                <ActionButton
                  label={t('common.continue')}
                  testID="import-classify-next"
                  prominent
                  onPress={() => setStep('glossary')}
                />
              </View>
            </View>
          ) : null}

          {step === 'glossary' && pending ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-step-glossary-card">
              <SectionHeading title={t('imports.stepGlossary')} />
              <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('imports.glossaryHint')}</Text>
              {exercises.length === 0 ? (
                <EmptyBlock message={t('imports.noExercises')} />
              ) : (
                exercises.map(exercise => (
                  <View key={exercise.name} style={styles.exerciseRow} testID={`import-exercise-${exercise.name}`}>
                    <View style={styles.exerciseMain}>
                      <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {exercise.name}
                      </Text>
                      <Text style={[styles.helper, { color: colors.textMuted }]} numberOfLines={1}>
                        {exercise.glossary_id
                          ? exercise.fuzzy_match === false
                            ? t('imports.matchExact')
                            : t('imports.matchFuzzy')
                          : t('imports.matchUnresolved')}
                      </Text>
                    </View>
                    {glossaryOverrides[exercise.name] ? (
                      <Badge label={t('imports.manualOverride')} tone="accent" />
                    ) : exercise.glossary_id ? (
                      <Badge
                        label={exercise.fuzzy_match === false ? t('imports.matchExact') : t('imports.matchFuzzy')}
                        tone={exercise.fuzzy_match === false ? 'success' : 'neutral'}
                      />
                    ) : (
                      <Badge label={t('imports.matchUnresolved')} tone="danger" />
                    )}
                  </View>
                ))
              )}
              <View style={styles.navRow}>
                <ActionButton label={t('common.back')} testID="import-glossary-back" onPress={() => setStep('classify')} />
                <ActionButton
                  label={t('common.continue')}
                  testID="import-glossary-next"
                  prominent
                  onPress={() => setStep('autoAdds')}
                />
              </View>
            </View>
          ) : null}

          {step === 'autoAdds' ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-step-autoadds-card">
              <SectionHeading title={t('imports.stepAutoAdds')} />
              <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('imports.autoAddsHint')}</Text>
              {autoAdds.length === 0 ? (
                <EmptyBlock message={t('imports.noAutoAdds')} />
              ) : (
                autoAdds.map((draft, index) => (
                  <View key={`${draft.name}-${index}`} style={styles.autoAddRow} testID={`import-autoadd-${index}`}>
                    <NumericField
                      label={t('imports.autoAddNameLabel')}
                      value={draft.name}
                      onChange={value =>
                        setAutoAdds(current =>
                          current.map((item, position) => (position === index ? { ...item, name: value } : item)),
                        )
                      }
                      testID={`import-autoadd-name-${index}`}
                    />
                    <View style={styles.chipRow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: draft.confirmed }}
                        testID={`import-autoadd-toggle-${index}`}
                        onPress={() =>
                          setAutoAdds(current =>
                            current.map((item, position) =>
                              position === index ? { ...item, confirmed: !item.confirmed } : item,
                            ),
                          )
                        }
                        style={({ pressed }) => [
                          styles.chip,
                          {
                            backgroundColor: draft.confirmed ? colors.accent : colors.bgElevated,
                            borderColor: colors.borderSubtle,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: draft.confirmed ? colors.onAccent : colors.textSecondary,
                            fontSize: 13,
                            fontWeight: '600',
                          }}
                        >
                          {draft.confirmed ? t('imports.autoAddAdd') : t('imports.autoAddSkip')}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
              <View style={styles.navRow}>
                <ActionButton label={t('common.back')} testID="import-autoadds-back" onPress={() => setStep('glossary')} />
                <ActionButton
                  label={t('common.continue')}
                  testID="import-autoadds-next"
                  prominent
                  onPress={() => setStep('preview')}
                />
              </View>
            </View>
          ) : null}

          {step === 'preview' && pending ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-step-preview-card">
              <SectionHeading title={t('imports.stepPreview')} />
              <Text style={[styles.helper, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                {pending.source_filename}
              </Text>
              {warnings.length > 0 ? (
                <View style={styles.warningList}>
                  {warnings.map((warning, index) => (
                    <Banner
                      key={`${warning.type}-${index}`}
                      message={`${warning.type}: ${warning.message}`}
                      tone="warning"
                      testID={`import-preview-warning-${index}`}
                    />
                  ))}
                </View>
              ) : null}
              {previewWeeks(pending).map(week => (
                <View key={week.week} style={styles.weekGroup} testID={`import-preview-week-${week.week}`}>
                  <Text style={[styles.weekHeading, { color: colors.textSecondary }, tabularNums]}>
                    {t('templates.weekLabel', { week: week.week })}
                  </Text>
                  {week.sessions.map((session, sessionIndex) => (
                    <View key={`${week.week}-${sessionIndex}`} style={styles.previewSession}>
                      <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {sessionLabel(session, sessionIndex)}
                      </Text>
                      {((session.exercises ?? []) as { name?: string; sets?: number; reps?: number | null }[]).slice(0, 5).map((exercise, exerciseIndex: number) => (
                        <Text
                          key={`${week.week}-${sessionIndex}-${exerciseIndex}`}
                          style={[styles.helper, { color: colors.textMuted }]}
                          numberOfLines={1}
                        >
                          {`${exercise?.name ?? ''} · ${exercise?.sets ?? ''} × ${exercise?.reps ?? ''}`}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              ))}
              <View style={styles.navRow}>
                <ActionButton label={t('common.back')} testID="import-preview-back" onPress={() => setStep('autoAdds')} />
                <ActionButton
                  label={t('common.continue')}
                  testID="import-preview-next"
                  prominent
                  onPress={() => setStep('apply')}
                />
              </View>
            </View>
          ) : null}

          {step === 'apply' && pending ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-step-apply-card">
              <SectionHeading title={t('imports.stepApply')} />
              <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('imports.applyHint')}</Text>
              <Text style={[styles.helper, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                {t('imports.importIdLabel', { id: importId ?? '' })}
              </Text>

              <View style={styles.fieldGroup}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('imports.mergeStrategyLabel')}</Text>
                <View style={styles.chipRow}>
                  {MERGE_STRATEGIES.map(strategy => {
                    const active = mergeStrategy === strategy
                    return (
                      <Pressable
                        key={strategy}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        testID={`import-merge-${strategy}`}
                        onPress={() => setMergeStrategy(strategy)}
                        style={({ pressed }) => [
                          styles.chip,
                          {
                            backgroundColor: active ? colors.accent : colors.bgElevated,
                            borderColor: colors.borderSubtle,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: active ? colors.onAccent : colors.textSecondary,
                            fontSize: 13,
                            fontWeight: '600',
                          }}
                        >
                          {mergeStrategyLabel(strategy)}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              </View>

              {sessionDates.length > 0 ? (
                <View style={styles.fieldGroup}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('imports.conflictsLabel')}</Text>
                  {sessionDates.map(date => (
                    <View key={date} style={styles.conflictRow} testID={`import-conflict-${date}`}>
                      <Text style={[styles.helper, { color: colors.textSecondary }, tabularNums]}>{date}</Text>
                      <View style={styles.chipRow}>
                        {(['skip', 'overwrite', 'merge'] as const).map(action => {
                          const active = (conflicts[date] ?? 'skip') === action
                          return (
                            <Pressable
                              key={action}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              testID={`import-conflict-${date}-${action}`}
                              onPress={() => setConflicts(current => ({ ...current, [date]: action }))}
                              style={({ pressed }) => [
                                styles.chip,
                                {
                                  backgroundColor: active ? colors.accent : colors.bgElevated,
                                  borderColor: colors.borderSubtle,
                                  opacity: pressed ? 0.85 : 1,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: active ? colors.onAccent : colors.textSecondary,
                                  fontSize: 12,
                                  fontWeight: '600',
                                }}
                              >
                                {action === 'skip'
                                  ? t('imports.conflictSkip')
                                  : action === 'overwrite'
                                    ? t('imports.conflictOverwrite')
                                    : t('imports.conflictMerge')}
                              </Text>
                            </Pressable>
                          )
                        })}
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}

              <NumericField
                label={t('imports.startDateLabel')}
                value={startDate}
                onChange={value => setStartDate(value.replace(/[^\d-]/g, '').slice(0, 10))}
                testID="import-start-date"
                placeholder={t('imports.startDatePlaceholder')}
                disabled={loading}
              />

              <View style={styles.navRow}>
                <ActionButton label={t('common.back')} testID="import-apply-back" onPress={() => setStep('preview')} />
                <ActionButton
                  label={loading ? t('common.saving') : t('imports.applyButton')}
                  testID="import-apply"
                  prominent
                  busy={loading}
                  disabled={loading}
                  onPress={() => {
                    void handleApply()
                  }}
                />
              </View>
              <Text style={[styles.helper, { color: colors.textMuted }]}>{t('imports.cancelHint')}</Text>
              <ActionButton
                label={t('common.cancel')}
                testID="import-cancel"
                onPress={() => router.back()}
                disabled={loading}
              />
            </View>
          ) : null}

          {step === 'done' ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="import-done-card">
              <SectionHeading title={t('imports.doneTitle')} />
              <Badge label={classification === 'template' ? t('imports.templateBadge') : t('imports.sessionBadge')} tone="success" />
              {importId ? (
                <Text style={[styles.helper, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                  {t('imports.importIdLabel', { id: importId })}
                </Text>
              ) : null}
              <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('imports.doneHint')}</Text>
              <View style={styles.navRow}>
                <ActionButton
                  label={classification === 'template' ? t('imports.goTemplates') : t('imports.goSessions')}
                  testID="import-done-go"
                  prominent
                  onPress={() => router.replace(classification === 'template' ? '/designer/templates' : '/designer/sessions')}
                />
                <ActionButton label={t('imports.importAnother')} testID="import-done-another" onPress={reset} />
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  )
}

function previewWeeks(
  pending: ImportPending,
): { week: number; sessions: Record<string, unknown>[] }[] {
  const sessions = (pending.ai_parse_result?.sessions ?? []) as Record<string, unknown>[]
  const byWeek = new Map<number, Record<string, unknown>[]>()
  for (const session of sessions) {
    const week = typeof session.week_number === 'number' ? session.week_number : 1
    const list = byWeek.get(week) ?? []
    list.push(session)
    byWeek.set(week, list)
  }
  return Array.from(byWeek.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([week, weekSessions]) => ({ week, sessions: weekSessions }))
}

function sessionLabel(session: Record<string, unknown>, index: number): string {
  const day = typeof session.day_of_week === 'string' ? session.day_of_week : ''
  const label = typeof session.label === 'string' ? session.label : ''
  const date = typeof session.date === 'string' ? session.date : ''
  const base = day || label || (date ? t('imports.datedSession', { date }) : t('imports.sessionFallback', { index: index + 1 }))
  return day && label ? `${day} · ${label}` : base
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
  stepsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  stepItem: {
    alignItems: 'center',
    gap: 3,
    minWidth: 52,
  },
  helper: {
    fontSize: 13,
    lineHeight: 18,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningList: {
    gap: 8,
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
  autoAddRow: {
    gap: 8,
  },
  weekGroup: {
    gap: 8,
  },
  weekHeading: {
    fontSize: 15,
    fontWeight: '700',
  },
  previewSession: {
    gap: 3,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(148,163,184,0.35)',
    padding: 10,
  },
  conflictRow: {
    gap: 6,
  },
  navRow: {
    flexDirection: 'row',
    gap: 8,
  },
})
