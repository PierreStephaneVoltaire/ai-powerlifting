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
} from 'react-native'
import { AppIcon } from '@/ui/app-icon'
import { DropdownSelect } from '@/ui/dropdown-select'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import {
  blockName,
  blockWeekNumbers,
  currentBlockId,
  fetchBiometricsProgram,
  recordBlock,
} from '@/domains/biometrics'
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
  const { readOnly: entryReadOnly, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [phases, setPhases] = useState<SupplementPhase[]>([])
  const [block, setBlock] = useState('current')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saved, setSaved] = useState(false)
  const [expandedPhase, setExpandedPhase] = useState<number | null>(null)
  const [expandedItem, setExpandedItem] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const loaded = await fetchBiometricsProgram()
        if (!active) return
        setProgram(loaded)
        const loadedPhases = loaded.supplement_phases ?? []
        setPhases(loadedPhases)
        const initialBlock = currentBlockId(loaded)
        setBlock(initialBlock)
        const matching = loadedPhases
          .filter((phase) => recordBlock(phase, 'supplement_phases', loaded) === initialBlock)
          .sort((a, b) => a.phase - b.phase)
        setExpandedPhase(matching[0]?.phase ?? null)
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
    const ids = (program?.meta?.blocks ?? [])
      .map((item) => String(item.id || item.block_id || ''))
      .filter(Boolean)
    const active = currentBlockId(program)
    const ordered = Array.from(new Set([active, ...ids]))
    return ordered.length ? ordered : [active]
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
    const earlier = phases.filter(
      (phase) => recordBlock(phase, 'supplement_phases', program) !== block && phase.items.length > 0,
    )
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
      const nextItems = [...next[phaseIndex].items, { name: '', dose: '' }]
      next[phaseIndex] = { ...next[phaseIndex], items: nextItems }
      setExpandedItem(supplementKey(phaseIndex, nextItems.length - 1))
      return next
    })
    setSaved(false)
  }, [])

  const removeItem = useCallback((phaseIndex: number, itemIndex: number) => {
    setPhases((previous) => {
      const next = [...previous]
      next[phaseIndex] = {
        ...next[phaseIndex],
        items: next[phaseIndex].items.filter((_, index) => index !== itemIndex),
      }
      return next
    })
    setExpandedItem(null)
    setSaved(false)
  }, [])

  const addPhase = useCallback(() => {
    const nextPhase = phases.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1
    setPhases((previous) => [
      ...previous,
      { phase: nextPhase, phase_name: `Phase ${nextPhase}`, notes: '', items: [], block_id: block },
    ])
    setExpandedPhase(nextPhase)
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
      setExpandedPhase(target.phase)
      return
    }
    const nextPhase = phases.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1
    setPhases((previous) => [
      ...previous,
      { phase: nextPhase, phase_name: 'Supplements', notes: '', items: [{ name: '', dose: '' }], block_id: block },
    ])
    setExpandedPhase(nextPhase)
    setSaved(false)
  }, [readOnly, filteredPhases, phases, addItem, block])

  const carryOver = useCallback(() => {
    if (readOnly || !previousPhase) return
    const nextPhase = phases.reduce((max, phase) => Math.max(max, phase.phase), 0) + 1
    setPhases((previous) => [
      ...previous,
      {
        ...previousPhase,
        phase: nextPhase,
        block_id: block,
        items: previousPhase.items.map((item) => ({ ...item })),
      },
    ])
    setExpandedPhase(nextPhase)
    setSaved(false)
  }, [readOnly, previousPhase, block, phases])

  const save = useCallback(async () => {
    if (readOnly || saving) return
    setSaving(true)
    setSaveError(false)
    try {
      await updateSupplementPhases(phases)
      setSaved(true)
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }, [readOnly, saving, phases])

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

  const weekOptions = [
    { value: '', label: '—' },
    ...blockWeeks.map((week) => ({ value: String(week), label: `W${week}` })),
  ]

  const blockDropdownOptions = availableBlocks.map((value) => ({
    value,
    label: value === activeBlock ? `${t('supplements.currentBlock')} · ${blockName(program, value)}` : blockName(program, value),
  }))

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.toolbar}>
          <Text style={[styles.toolbarSubtitle, { color: colors.textSecondary }]}>
            {t('supplements.subtitle')}
          </Text>
          <DropdownSelect
            label={t('supplements.blockLabel')}
            value={block}
            options={blockDropdownOptions}
            onChange={(nextBlock) => {
              setBlock(nextBlock)
              setExpandedItem(null)
              const nextPhases = phases
                .filter((phase) => recordBlock(phase, 'supplement_phases', program) === nextBlock)
                .sort((a, b) => a.phase - b.phase)
              setExpandedPhase(nextPhases[0]?.phase ?? null)
            }}
            testID="supplements-block-picker"
          />
        </View>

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
              const isOpen = expandedPhase === phase.phase
              return (
                <View
                  key={`${phase.block_id ?? 'current'}-${phase.phase}-${originalIndex}`}
                  style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    testID={`supplements-phase-${phase.phase}`}
                    onPress={() => { setExpandedPhase(isOpen ? null : phase.phase) }}
                    style={styles.phaseHeader}
                  >
                    <View style={[styles.phaseBadge, { backgroundColor: colors.accentBlueDim }]}>
                      <Text style={[{ color: colors.accent, fontSize: 11, fontWeight: '700' }, tabularNums]}>
                        {`P${phase.phase}`}
                      </Text>
                    </View>
                    <View style={styles.phaseHeaderCopy}>
                      <Text style={[styles.phaseName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {phase.phase_name || `Phase ${phase.phase}`}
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
                        <View style={styles.weekCol}>
                          <DropdownSelect
                            label={t('supplements.startWeek')}
                            value={phase.start_week != null ? String(phase.start_week) : ''}
                            options={weekOptions}
                            disabled={readOnly}
                            onChange={(value) => { updatePhase(originalIndex, { start_week: value ? Number(value) : undefined }) }}
                            testID={`supplements-phase-${phase.phase}-start-week`}
                          />
                        </View>
                        <View style={styles.weekCol}>
                          <DropdownSelect
                            label={t('supplements.endWeek')}
                            value={phase.end_week != null ? String(phase.end_week) : ''}
                            options={weekOptions}
                            disabled={readOnly}
                            onChange={(value) => { updatePhase(originalIndex, { end_week: value ? Number(value) : undefined }) }}
                            testID={`supplements-phase-${phase.phase}-end-week`}
                          />
                        </View>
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
                        style={[
                          styles.input,
                          styles.inputMultiline,
                          { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated },
                        ]}
                      />

                      {phase.items.length === 0 ? (
                        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('supplements.noItems')}</Text>
                      ) : (
                        <View style={styles.items}>
                          {phase.items.map((item, itemIndex) => {
                            const key = supplementKey(originalIndex, itemIndex)
                            const itemOpen = expandedItem === key
                            return (
                              <View
                                key={key}
                                style={[
                                  styles.itemCard,
                                  { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated },
                                ]}
                              >
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityState={{ expanded: itemOpen }}
                                  testID={`supplements-item-toggle-${originalIndex}-${itemIndex}`}
                                  onPress={() => setExpandedItem(itemOpen ? null : key)}
                                  style={styles.itemSummaryRow}
                                >
                                  <View style={styles.itemSummaryCopy}>
                                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                      {item.name || t('supplements.compoundPlaceholder')}
                                    </Text>
                                    {item.dose ? (
                                      <Text style={[styles.itemDose, { color: colors.accent }, tabularNums]} numberOfLines={1}>
                                        {item.dose}
                                      </Text>
                                    ) : null}
                                    {!itemOpen && item.notes ? (
                                      <Text style={[styles.itemNotesPreview, { color: colors.textSecondary }]} numberOfLines={2}>
                                        {item.notes}
                                      </Text>
                                    ) : null}
                                    <View style={styles.pillRow}>
                                      {item.dose_assessment ? (
                                        <View style={[styles.miniPill, { backgroundColor: colors.bgSurface }]}>
                                          <Text style={{ color: colors.textSecondary, fontSize: 10, fontWeight: '700' }}>
                                            {t(`supplements.dose.${item.dose_assessment}`)}
                                          </Text>
                                        </View>
                                      ) : null}
                                      {item.wada_prohibited === true ? (
                                        <View style={[styles.miniPill, { backgroundColor: colors.bgSurface }]}>
                                          <Text style={{ color: colors.destructive, fontSize: 10, fontWeight: '700' }}>
                                            {t('supplements.prohibited')}
                                          </Text>
                                        </View>
                                      ) : null}
                                      {item.questionable_benefits === true ? (
                                        <View style={[styles.miniPill, { backgroundColor: colors.bgSurface }]}>
                                          <Text style={{ color: colors.statusSkipped, fontSize: 10, fontWeight: '700' }}>
                                            {t('supplements.questionable')}
                                          </Text>
                                        </View>
                                      ) : null}
                                    </View>
                                  </View>
                                  <AppIcon
                                    ios={itemOpen ? 'chevron.down' : 'chevron.right'}
                                    android={itemOpen ? 'expand_more' : 'chevron_right'}
                                    size={14}
                                    color={colors.textMuted}
                                  />
                                </Pressable>

                                {itemOpen ? (
                                  <View style={[styles.itemDetails, { borderTopColor: colors.borderSubtle }]}>
                                    <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('supplements.compound')}</Text>
                                    <TextInput
                                      accessibilityLabel={t('supplements.compound')}
                                      testID={`supplements-item-name-${originalIndex}-${itemIndex}`}
                                      value={item.name}
                                      onChangeText={(value) => { updateItem(originalIndex, itemIndex, { name: value }) }}
                                      placeholder={t('supplements.compoundPlaceholder')}
                                      placeholderTextColor={colors.textMuted}
                                      editable={!readOnly}
                                      style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface }]}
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
                                      style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface }, tabularNums]}
                                    />
                                    <DropdownSelect
                                      label={t('supplements.doseAssessment')}
                                      value={item.dose_assessment ?? ''}
                                      disabled={readOnly}
                                      options={[
                                        { value: '', label: t('supplements.unassessed') },
                                        ...DOSE_ASSESSMENTS.map((option) => ({
                                          value: option,
                                          label: t(`supplements.dose.${option}`),
                                        })),
                                      ]}
                                      onChange={(value) => {
                                        updateItem(originalIndex, itemIndex, {
                                          dose_assessment: value ? (value as DoseAssessment) : undefined,
                                        })
                                      }}
                                      testID={`supplements-item-assessment-${originalIndex}-${itemIndex}`}
                                    />
                                    <DropdownSelect
                                      label={t('supplements.benefits')}
                                      value={tristateFrom(item.questionable_benefits)}
                                      disabled={readOnly}
                                      options={[
                                        { value: 'unset', label: t('supplements.unassessed') },
                                        { value: 'true', label: t('supplements.questionable') },
                                        { value: 'false', label: t('supplements.supported') },
                                      ]}
                                      onChange={(value) => {
                                        updateItem(originalIndex, itemIndex, { questionable_benefits: boolFrom(value as TristateValue) })
                                      }}
                                      testID={`supplements-item-benefits-${originalIndex}-${itemIndex}`}
                                    />
                                    <DropdownSelect
                                      label={t('supplements.wada')}
                                      value={tristateFrom(item.wada_prohibited)}
                                      disabled={readOnly}
                                      options={[
                                        { value: 'unset', label: t('supplements.unverified') },
                                        { value: 'true', label: t('supplements.prohibited') },
                                        { value: 'false', label: t('supplements.notProhibited') },
                                      ]}
                                      onChange={(value) => {
                                        updateItem(originalIndex, itemIndex, { wada_prohibited: boolFrom(value as TristateValue) })
                                      }}
                                      testID={`supplements-item-wada-${originalIndex}-${itemIndex}`}
                                    />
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
                                      style={[styles.input, styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface }]}
                                    />
                                    {!readOnly ? (
                                      <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={t('supplements.removeItem')}
                                        testID={`supplements-item-remove-${originalIndex}-${itemIndex}`}
                                        onPress={() => { removeItem(originalIndex, itemIndex) }}
                                        style={({ pressed }) => [styles.smallButton, { backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 }]}
                                      >
                                        <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>{t('common.remove')}</Text>
                                      </Pressable>
                                    ) : null}
                                  </View>
                                ) : null}
                              </View>
                            )
                          })}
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
                            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('supplements.addSupplement')}</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            testID={`supplements-phase-${phase.phase}-delete`}
                            onPress={() => { removePhase(originalIndex) }}
                            style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                          >
                            <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '700' }}>{t('common.delete')}</Text>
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
            disabled={saving}
            testID="supplements-save"
            onPress={() => { void save() }}
            style={({ pressed }) => [
              styles.saveButton,
              { backgroundColor: colors.accent, opacity: saving ? 0.6 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
              {saving ? t('common.saving') : t('common.save')}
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
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  toolbar: {
    gap: 10,
  },
  toolbarSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  smallButton: {
    minHeight: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  list: {
    gap: 12,
  },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  emptyCard: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  phaseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  phaseBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  phaseHeaderCopy: {
    flex: 1,
    minWidth: 0,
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
    paddingTop: 4,
  },
  weekRow: {
    flexDirection: 'row',
    gap: 10,
  },
  weekCol: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  inputMultiline: {
    minHeight: 88,
    textAlignVertical: 'top',
    lineHeight: 20,
  },
  items: {
    gap: 8,
  },
  itemCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  itemSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemSummaryCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  itemDose: {
    fontSize: 12,
    fontWeight: '600',
  },
  itemNotesPreview: {
    fontSize: 12,
    lineHeight: 17,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  miniPill: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  itemDetails: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  phaseActions: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
})
