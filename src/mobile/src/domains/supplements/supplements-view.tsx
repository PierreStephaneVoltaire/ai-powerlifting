import type { Program, Supplement, SupplementPhase } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native'
import { Host, Picker } from '@expo/ui'
import { AppIcon } from '@/ui/app-icon'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { fetchBiometricsProgram, currentBlockId, recordBlock, blockWeekNumbers } from '@/domains/biometrics'
import { updateSupplementPhases } from './api'

const DOSE_ASSESSMENTS = ['below_range', 'within_range', 'above_range'] as const
type DoseAssessment = (typeof DOSE_ASSESSMENTS)[number]

type TristateValue = 'unset' | 'true' | 'false'

function tristateFrom(value: boolean | undefined): TristateValue {
  if (value === true) return 'true'
  if (value === false) return 'false'
  return 'unset'
}

function boolFrom(value: TristateValue): boolean | undefined {
  if (value === 'true') return true
  if (value === 'false') return false
  return undefined
}

function phaseWeekLabel(phase: SupplementPhase): string {
  if (phase.start_week == null && phase.end_week == null) return 'W?'
  return `W${phase.start_week ?? '?'}–W${phase.end_week ?? '?'}`
}

function supplementKey(phaseIndex: number, itemIndex: number): string {
  return `${phaseIndex}-${itemIndex}`
}

export interface SupplementsViewProps {
  testID?: string
}

export function SupplementsView({ testID = 'supplements-view' }: SupplementsViewProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { readOnly: entryReadOnly, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [phases, setPhases] = useState<SupplementPhase[]>([])
  const [block, setBlock] = useState('current')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saved, setSaved] = useState(false)
  const [expanded, setExpanded] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const loaded = await fetchBiometricsProgram()
        if (!active) return
        setProgram(loaded)
        setPhases(loaded.supplement_phases ?? [])
        setBlock(currentBlockId(loaded))
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete])

  const availableBlocks = useMemo(() => {
    const ids = (program?.meta?.blocks ?? []).map((item) => item.id).filter(Boolean)
    return ids.length ? ids : [currentBlockId(program)]
  }, [program])

  const activeBlock = currentBlockId(program)
  const readOnly = entryReadOnly || block !== activeBlock

  const filteredPhases = useMemo(
    () => phases.filter((phase) => recordBlock(phase, 'supplement_phases', program) === block),
    [phases, block, program],
  )
  const sortedPhases = useMemo(
    () => [...filteredPhases].sort((a, b) => a.phase - b.phase),
    [filteredPhases],
  )
  const blockWeeks = useMemo(() => blockWeekNumbers(program, block), [program, block])

  const previousPhase = useMemo(() => {
    const earlier = phases.filter((phase) => recordBlock(phase, 'supplement_phases', program) !== block && phase.items.length > 0)
    return [...earlier].sort((a, b) => b.phase - a.phase)[0] ?? null
  }, [phases, block, program])

  const updatePhase = useCallback((index: number, updates: Partial<SupplementPhase>) => {
    setPhases((previous) => {
      const next = [...previous]
      next[index] = { ...next[index], ...updates }
      return next
    })
    setSaved(false)
  }, [])

  const updateItem = useCallback((phaseIndex: number, itemIndex: number, updates: Partial<Supplement>) => {
    setPhases((previous) => {
      const next = [...previous]
      const items = [...next[phaseIndex].items]
      items[itemIndex] = { ...items[itemIndex], ...updates }
      next[phaseIndex] = { ...next[phaseIndex], items }
      return next
    })
    setSaved(false)
  }, [])

  const addItem = useCallback((phaseIndex: number) => {
    setPhases((previous) => {
      const next = [...previous]
      next[phaseIndex] = { ...next[phaseIndex], items: [...next[phaseIndex].items, { name: '', dose: '' }] }
      return next
    })
    setSaved(false)
  }, [])

  const removeItem = useCallback((phaseIndex: number, itemIndex: number) => {
    setPhases((previous) => {
      const next = [...previous]
      next[phaseIndex] = { ...next[phaseIndex], items: next[phaseIndex].items.filter((_, index) => index !== itemIndex) }
      return next
    })
    setSaved(false)
  }, [])

  const addPhase = useCallback(() => {
    setPhases((previous) => {
      const maxPhase = previous.reduce((max, phase) => Math.max(max, phase.phase), 0)
      const nextPhase = maxPhase + 1
      return [
        ...previous,
        { phase: nextPhase, phase_name: `Phase ${nextPhase}`, notes: '', items: [], block_id: block },
      ]
    })
    setExpanded(phases.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1)
    setSaved(false)
  }, [block, phases])

  const removePhase = useCallback((index: number) => {
    if (readOnly) return
    Alert.alert(t('supplements.deletePhaseTitle'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: () => {
          setPhases((previous) => previous.filter((_, position) => position !== index))
          setSaved(false)
        },
      },
    ])
  }, [readOnly])

  const addSupplement = useCallback(() => {
    if (readOnly) return
    const target = [...filteredPhases].sort((a, b) => b.phase - a.phase)[0]
    if (target) {
      const targetIndex = phases.indexOf(target)
      addItem(targetIndex)
      setExpanded(target.phase)
      return
    }
    const nextPhase = phases.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1
    setPhases((previous) => [
      ...previous,
      { phase: nextPhase, phase_name: 'Supplements', notes: '', items: [{ name: '', dose: '' }], block_id: block },
    ])
    setExpanded(nextPhase)
    setSaved(false)
  }, [readOnly, filteredPhases, phases, addItem, block])

  const carryOver = useCallback(() => {
    if (readOnly || !previousPhase) return
    setPhases((previous) => {
      const nextPhase = previous.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1
      return [
        ...previous,
        {
          phase: nextPhase,
          phase_name: previousPhase.phase_name,
          notes: previousPhase.notes,
          items: previousPhase.items.map((item) => ({ ...item })),
          block_id: block,
        },
      ]
    })
    setExpanded(phases.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1)
    setSaved(false)
  }, [readOnly, previousPhase, block, phases])

  const handleSave = useCallback(async () => {
    if (saving) return
    setSaving(true)
    setSaveError(false)
    try {
      const sorted = [...phases].sort((a, b) => a.phase - b.phase)
      await updateSupplementPhases(sorted)
      setPhases(sorted)
      setSaved(true)
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }, [phases, saving])

  if (loading) {
    return (
      <View style={[styles.screen, styles.center, { backgroundColor: colors.bgBase }]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (error || !program) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('supplements.loadError')}</Text>
        </View>
      </View>
    )
  }

  const weekOptions = [{ value: '', label: '—' }, ...blockWeeks.map((week) => ({ value: String(week), label: `W${week}` }))]

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <View style={styles.toolbar}>
        <View style={styles.toolbarCopy}>
          <Text style={[styles.toolbarTitle, { color: colors.textPrimary }]}>{t('supplements.title')}</Text>
          <Text style={[styles.toolbarSubtitle, { color: colors.textSecondary }]}>{t('supplements.subtitle')}</Text>
        </View>
        <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
          <Picker<string>
            selectedValue={block}
            onValueChange={setBlock}
            accessibilityLabel={t('supplements.blockLabel')}
            testID="supplements-block-picker"
          >
            {availableBlocks.map((value) => (
              <Picker.Item key={value} label={value === activeBlock ? t('supplements.currentBlock') : value} value={value} />
            ))}
          </Picker>
        </Host>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        {readOnly ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('supplements.readOnly')}</Text>
          </View>
        ) : null}

        {!readOnly ? (
          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              testID="supplements-add"
              onPress={addSupplement}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('supplements.addSupplement')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              testID="supplements-new-phase"
              onPress={addPhase}
              style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('supplements.newPhase')}</Text>
            </Pressable>
          </View>
        ) : null}

        {saveError ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.destructive }]}>
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{t('supplements.saveFailed')}</Text>
          </View>
        ) : null}
        {saved && !saving ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('supplements.saved')}</Text>
          </View>
        ) : null}

        {sortedPhases.length === 0 ? (
          <View style={[styles.card, styles.emptyCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
              {t('supplements.empty')}
            </Text>
            {!readOnly && previousPhase ? (
              <Pressable
                accessibilityRole="button"
                testID="supplements-carry-over"
                onPress={carryOver}
                style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>
                  {t('supplements.carryOver')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.list}>
            {sortedPhases.map((phase) => {
              const originalIndex = phases.indexOf(phase)
              const isOpen = expanded === phase.phase
              return (
                <View key={`${phase.block_id ?? 'current'}-${phase.phase}-${originalIndex}`} style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    testID={`supplements-phase-${phase.phase}`}
                    onPress={() => { setExpanded(isOpen ? null : phase.phase) }}
                    style={styles.phaseHeader}
                  >
                    <Text style={[styles.phaseNumber, { color: colors.textMuted }, tabularNums]}>
                      {t('supplements.phaseNumber')} {phase.phase}
                    </Text>
                    <View style={styles.phaseHeaderCopy}>
                      <Text style={[styles.phaseName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {phase.phase_name}
                      </Text>
                      <Text style={[styles.phaseMeta, { color: colors.textMuted }, tabularNums]}>
                        {`${phase.items.length} ${t('supplements.items')} · ${phaseWeekLabel(phase)}`}
                      </Text>
                    </View>
                    <AppIcon
                      ios={isOpen ? 'chevron.down' : 'chevron.right'}
                      android={isOpen ? 'expand_more' : 'chevron_right'}
                      size={16}
                      color={colors.textMuted}
                    />
                  </Pressable>

                  {isOpen ? (
                    <View style={styles.phaseBody}>
                      <View style={styles.weekRow}>
                        <Text style={[styles.weekLabel, { color: colors.textSecondary }]}>{t('supplements.startWeek')}</Text>
                        <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                          <Picker<string>
                            selectedValue={phase.start_week != null ? String(phase.start_week) : ''}
                            onValueChange={(value) => { updatePhase(originalIndex, { start_week: value ? Number(value) : undefined }) }}
                            enabled={!readOnly}
                            accessibilityLabel={t('supplements.startWeek')}
                            testID={`supplements-phase-${phase.phase}-start-week`}          >
                            {weekOptions.map((option) => (
                              <Picker.Item key={`start-${option.value}`} label={option.label} value={option.value} />
                            ))}
                          </Picker>
                        </Host>
                        <Text style={[styles.weekLabel, { color: colors.textSecondary }]}>{t('supplements.endWeek')}</Text>
                        <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                          <Picker<string>
                            selectedValue={phase.end_week != null ? String(phase.end_week) : ''}
                            onValueChange={(value) => { updatePhase(originalIndex, { end_week: value ? Number(value) : undefined }) }}
                            enabled={!readOnly}
                            accessibilityLabel={t('supplements.endWeek')}
                            testID={`supplements-phase-${phase.phase}-end-week`}          >
                            {weekOptions.map((option) => (
                              <Picker.Item key={`end-${option.value}`} label={option.label} value={option.value} />
                            ))}
                          </Picker>
                        </Host>
                      </View>

                      <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.phaseNotes')}</Text>
                      <TextInput
                        accessibilityLabel={t('supplements.phaseNotes')}
                        testID={`supplements-phase-${phase.phase}-notes`}        
                        value={phase.notes}
                        onChangeText={(value) => { updatePhase(originalIndex, { notes: value }) }}
                        placeholder={t('supplements.phaseNotesPlaceholder')}
                        placeholderTextColor={colors.textMuted}
                        multiline
                        editable={!readOnly}
                        style={[styles.input, styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                      />

                      {phase.items.length === 0 ? (
                        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('supplements.noItems')}</Text>
                      ) : (
                        <View style={styles.items}>
                          {phase.items.map((item, itemIndex) => (
                            <View key={supplementKey(originalIndex, itemIndex)} style={[styles.itemCard, { borderColor: colors.borderSubtle }]}>
                              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.compound')}</Text>
                              <TextInput
                                accessibilityLabel={t('supplements.compound')}
                                testID={`supplements-item-name-${originalIndex}-${itemIndex}`}      
                                value={item.name}
                                onChangeText={(value) => { updateItem(originalIndex, itemIndex, { name: value }) }}
                                placeholder={t('supplements.compoundPlaceholder')}
                                placeholderTextColor={colors.textMuted}
                                editable={!readOnly}
                                style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                              />
                              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.totalDose')}</Text>
                              <TextInput
                                accessibilityLabel={t('supplements.totalDose')}
                                testID={`supplements-item-dose-${originalIndex}-${itemIndex}`}    
                                value={item.dose}
                                onChangeText={(value) => { updateItem(originalIndex, itemIndex, { dose: value }) }}
                                placeholder={t('supplements.dosePlaceholder')}
                                placeholderTextColor={colors.textMuted}
                                editable={!readOnly}
                                style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                              />
                              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.doseAssessment')}</Text>
                              <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                                <Picker<string>
                                  selectedValue={item.dose_assessment ?? ''}
                                  onValueChange={(value) => {
                                    updateItem(originalIndex, itemIndex, {
                                      dose_assessment: value ? (value as DoseAssessment) : undefined,
                                    })
                                  }}
                                  enabled={!readOnly}
                                  accessibilityLabel={t('supplements.doseAssessment')}
                                  testID={`supplements-item-assessment-${originalIndex}-${itemIndex}`}      
                                >
                                  <Picker.Item label={t('supplements.unassessed')} value='' />
                                  {DOSE_ASSESSMENTS.map((option) => (
                                    <Picker.Item key={option} label={t(`supplements.dose.${option}`)} value={option} />
                                  ))}
                                </Picker>
                              </Host>
                              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.benefits')}</Text>
                              <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                                <Picker<string>
                                  selectedValue={tristateFrom(item.questionable_benefits)}
                                  onValueChange={(value) => {
                                    updateItem(originalIndex, itemIndex, { questionable_benefits: boolFrom(value as TristateValue) })
                                  }}
                                  enabled={!readOnly}
                                  accessibilityLabel={t('supplements.benefits')}
                                  testID={`supplements-item-benefits-${originalIndex}-${itemIndex}`}  
                                >
                                  <Picker.Item label={t('supplements.unassessed')} value='unset' />
                                  <Picker.Item label={t('supplements.questionable')} value='true' />
                                  <Picker.Item label={t('supplements.supported')} value='false' />
                                </Picker>
                              </Host>
                              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.wada')}</Text>
                              <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                                <Picker<string>
                                  selectedValue={tristateFrom(item.wada_prohibited)}
                                  onValueChange={(value) => {
                                    updateItem(originalIndex, itemIndex, { wada_prohibited: boolFrom(value as TristateValue) })
                                  }}
                                  enabled={!readOnly}
                                  accessibilityLabel={t('supplements.wada')}
                                  testID={`supplements-item-wada-${originalIndex}-${itemIndex}`}    
                                >
                                  <Picker.Item label={t('supplements.unverified')} value='unset' />
                                  <Picker.Item label={t('supplements.prohibited')} value='true' />
                                  <Picker.Item label={t('supplements.notProhibited')} value='false' />
                                </Picker>
                              </Host>
                              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.itemNotes')}</Text>
                              <TextInput
                                accessibilityLabel={t('supplements.itemNotes')}
                                testID={`supplements-item-notes-${originalIndex}-${itemIndex}`}    
                                value={item.notes ?? ''}
                                onChangeText={(value) => { updateItem(originalIndex, itemIndex, { notes: value }) }}
                                placeholder={t('supplements.itemNotesPlaceholder')}
                                placeholderTextColor={colors.textMuted}
                                multiline
                                editable={!readOnly}
                                style={[styles.input, styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                              />
                              {!readOnly ? (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={t('supplements.removeItem')}
                                  testID={`supplements-item-remove-${originalIndex}-${itemIndex}`} 
                                  onPress={() => { removeItem(originalIndex, itemIndex) }}
                                  style={({ pressed }) => [styles.smallButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                                >
                                  <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>{t('common.remove')}</Text>
                                </Pressable>
                              ) : null}
                            </View>
                          ))}
                        </View>
                      )}

                      {!readOnly ? (
                        <View style={styles.phaseActions}>
                          <Pressable
                            accessibilityRole="button"
                            testID={`supplements-phase-${phase.phase}-add-item`} 
                            onPress={() => { addItem(originalIndex) }}
                            style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                          >
                            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('supplements.addItem')}</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            testID={`supplements-phase-${phase.phase}-delete`}  
                            onPress={() => { removePhase(originalIndex) }}
                            style={({ pressed }) => [styles.smallButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                          >
                            <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>{t('supplements.deletePhase')}</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              )
            })}
          </View>
        )}

        {!readOnly ? (
          <Pressable
            accessibilityRole="button"
            testID="supplements-save"
            disabled={saving}
            onPress={() => { void handleSave() }}
            style={({ pressed }) => [
              styles.primaryButton,
              { backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
              {saving ? t('supplements.saving') : t('common.save')}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  toolbarCopy: {
    flex: 1,
    gap: 2,
  },
  toolbarTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  toolbarSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  content: {
    padding: 16,
    paddingTop: 4,
    gap: 12,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
    gap: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallButton: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  list: {
    gap: 12,
  },
  phaseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
  },
  phaseNumber: {
    fontSize: 12,
    fontWeight: '700',
  },
  phaseHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  phaseName: {
    fontSize: 15,
    fontWeight: '700',
  },
  phaseMeta: {
    fontSize: 12,
  },
  phaseBody: {
    gap: 10,
    marginTop: 8,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  weekLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  inputMultiline: {
    minHeight: 80,
    paddingTop: 10,
    paddingBottom: 10,
    textAlignVertical: 'top',
  },
  items: {
    gap: 10,
  },
  itemCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  phaseActions: {
    flexDirection: 'row',
    gap: 10,
  },
})
