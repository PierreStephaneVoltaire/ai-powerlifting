import type { BlockTransitionInput, Program, TrainingBlock, WeekStartDay } from '@powerlifting/types'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { Host } from '@expo/ui'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { transitionBlock } from './api'
import { activeBlockId, blockIdOf, isoToday, isValidIsoDate, weekStartDayName, weekStartDays, weekStartForBlock } from './dates'
import { DesignerBanner, DesignerButton, DesignerCard, DesignerInput } from './ui'

const LIFTS = ['squat', 'bench', 'deadlift'] as const
type Lift = (typeof LIFTS)[number]

const ACTION_KEY = {
  rename: 'designer.blocks.rename',
  complete: 'designer.blocks.complete',
  complete_and_start: 'designer.blocks.completeAndStart',
  start_next: 'designer.blocks.startNext',
} as const satisfies Record<BlockTransitionInput['action'], string>

const LIFT_LABEL: Record<Lift, StringKey> = {
  squat: 'designer.blocks.squatMax',
  bench: 'designer.blocks.benchMax',
  deadlift: 'designer.blocks.deadliftMax',
}

interface BlockTransitionPanelProps {
  program: Program | null
  reload: () => Promise<void>
}

interface TransitionForm {
  action: BlockTransitionInput['action']
  blockId: string
  name: string
  startDate: string
  weekStart: WeekStartDay
  maxes: Record<Lift, string>
}

export function BlockTransitionPanel({ program, reload }: BlockTransitionPanelProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [form, setForm] = useState<TransitionForm | null>(null)
  const [preview, setPreview] = useState<TransitionForm | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const blocks = useMemo<TrainingBlock[]>(() => program?.meta.blocks ?? [], [program])
  const active = useMemo(() => blocks.find(block => block.status === 'active') ?? null, [blocks])
  const archived = useMemo(() => blocks.filter(block => block.status === 'completed'), [blocks])
  const hasActive = Boolean(active) || blocks.length === 0
  const sourceBlock = hasActive ? active : archived[archived.length - 1] ?? null
  const sourceId = hasActive ? activeBlockId(program) ?? 'current' : sourceBlock ? blockIdOf(sourceBlock) : ''
  const unfinished = (program?.sessions ?? []).filter(
    session => (session.block || 'current') === 'current' && !session.completed && session.status !== 'skipped',
  ).length
  const fallbackName = program?.meta.program_name ?? ''
  const displayName = active?.name || (hasActive ? fallbackName : t('designer.blocks.completedFallback'))

  function open(nextAction: BlockTransitionInput['action']) {
    setNotice(null)
    setError(null)
    setPreview(null)
    setForm({
      action: nextAction,
      blockId: sourceId,
      name: nextAction === 'rename' ? sourceBlock?.name || fallbackName : t('designer.blocks.nextBlockDefault'),
      startDate: isoToday(),
      weekStart: weekStartForBlock(program),
      maxes: {
        squat: String(program?.current_maxes?.squat ?? 0),
        bench: String(program?.current_maxes?.bench ?? 0),
        deadlift: String(program?.current_maxes?.deadlift ?? 0),
      },
    })
  }

  function previewRows(candidate: TransitionForm): { key: string; value: string }[] {
    const rows: { key: string; value: string }[] = []
    const blockName = blocks.find(block => blockIdOf(block) === candidate.blockId)?.name || fallbackName
    rows.push({ key: t('designer.blocks.previewBlock'), value: blockName })
    if (candidate.action === 'rename') {
      rows.push({ key: t('designer.blocks.blockName'), value: candidate.name })
      return rows
    }
    rows.push({ key: t('designer.blocks.previewAction'), value: t(ACTION_KEY[candidate.action]) })
    if (candidate.action !== 'complete') {
      rows.push({ key: t('designer.blocks.nextBlockName'), value: candidate.name })
      rows.push({ key: t('designer.blocks.startDate'), value: candidate.startDate })
      rows.push({ key: t('designer.blocks.weekStarts'), value: candidate.weekStart })
      for (const lift of LIFTS) {
        rows.push({ key: t(LIFT_LABEL[lift]), value: `${candidate.maxes[lift] || '0'} kg` })
      }
    }
    return rows
  }

  function validate(candidate: TransitionForm | null): boolean {
    if (!candidate) return false
    if (candidate.action === 'rename') return candidate.name.trim().length > 0
    if (candidate.action === 'complete') return true
    return candidate.name.trim().length > 0
      && isValidIsoDate(candidate.startDate)
      && LIFTS.every(lift => Number(candidate.maxes[lift]) > 0)
  }

  async function submit() {
    if (!preview || !sourceId) return
    const starting = preview.action === 'start_next' || preview.action === 'complete_and_start'
    const payload: BlockTransitionInput = {
      action: preview.action,
      block_id: preview.action === 'rename' ? preview.blockId : sourceId,
      current_name: preview.name.trim() || undefined,
      ...(preview.action === 'rename' ? { name: preview.name.trim() } : {}),
      ...(starting
        ? {
            name: preview.name.trim(),
            start_date: preview.startDate,
            week_start_day: preview.weekStart,
            start_maxes_kg: {
              squat: Number(preview.maxes.squat),
              bench: Number(preview.maxes.bench),
              deadlift: Number(preview.maxes.deadlift),
            },
            next_program: { phases: [], sessions: [] },
          }
        : {}),
    }
    setPending(true)
    setError(null)
    try {
      await transitionBlock(payload)
      await reload()
      setPreview(null)
      setForm(null)
      setNotice(t('designer.blocks.transitioned'))
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : t('designer.blocks.transitionFailed'))
    } finally {
      setPending(false)
    }
  }

  if (!program) return null

  return (
    <DesignerCard testID="block-transition-panel" style={styles.card}>
      <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
        {displayName}
      </Text>
      {notice ? <DesignerBanner tone="success" title={notice} testID="block-transition-notice" /> : null}
      <View style={styles.actions}>
        <DesignerButton
          label={t('designer.blocks.rename')}
          testID="block-transition-rename"
          disabled={!sourceId}
          onPress={() => open('rename')}
          buttonStyle={styles.actionButton}
        />
        {hasActive ? (
          <DesignerButton
            label={t('designer.blocks.complete')}
            testID="block-transition-complete"
            onPress={() => open('complete')}
            buttonStyle={styles.actionButton}
          />
        ) : null}
        <DesignerButton
          label={hasActive ? t('designer.blocks.completeAndStart') : t('designer.blocks.startNext')}
          variant="primary"
          testID="block-transition-start"
          disabled={!sourceId}
          onPress={() => open(hasActive ? 'complete_and_start' : 'start_next')}
          buttonStyle={styles.actionButton}
        />
      </View>
      <View testID="block-transition-verify" style={styles.verify}>
        <View style={styles.verifyRow}>
          <Text style={[styles.verifyLabel, { color: colors.textMuted }]}>{t('designer.blocks.currentBlock')}</Text>
          <Text
            testID="block-transition-verify-current"
            style={[styles.verifyValue, { color: colors.textPrimary }, tabularNums]}
            numberOfLines={1}
          >
            {active
              ? `${active.name} · ${activeBlockId(program) ?? 'current'}`
              : hasActive
                ? `${fallbackName} · current`
                : t('designer.blocks.none')}
          </Text>
        </View>
        {archived.map((block, index) => (
          <View key={blockIdOf(block) || index} style={styles.verifyRow}>
            <Text style={[styles.verifyLabel, { color: colors.textMuted }]}>{t('designer.blocks.archivedBlock')}</Text>
            <Text
              testID={`block-transition-verify-archived-${index}`}
              style={[styles.verifyValue, { color: colors.textSecondary }, tabularNums]}
              numberOfLines={1}
            >
              {`${block.name} · ${block.status}`}
            </Text>
          </View>
        ))}
      </View>

      <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
        <BottomSheet
          index={form !== null && preview === null ? 0 : -1}
          snapPoints={['85%']}
          onClose={() => {
            if (!pending) {
              setForm(null)
              setPreview(null)
            }
          }}
        >
          {form ? (
            <View testID="block-transition-form" style={styles.sheet}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t(ACTION_KEY[form.action])}</Text>
              <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
                {form.action === 'rename' && blocks.length > 0 ? (
                  <>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('designer.blocks.blockLabel')}</Text>
                    <View style={styles.chipRow}>
                      {blocks.map(block => (
                        <Pressable
                          key={blockIdOf(block)}
                          accessibilityRole="button"
                          testID={`block-transition-rename-target-${blockIdOf(block)}`}
                          onPress={() => setForm(previous => previous ? { ...previous, blockId: blockIdOf(block), name: block.name } : previous)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: form.blockId === blockIdOf(block) ? colors.accent : colors.bgElevated,
                              borderColor: colors.borderSubtle,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: form.blockId === blockIdOf(block) ? colors.onAccent : colors.textPrimary }]}>
                            {block.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <DesignerInput
                      label={t('designer.blocks.blockName')}
                      value={form.name}
                      onValueChange={value => setForm(previous => previous ? { ...previous, name: value } : previous)}
                      maxLength={80}
                      testID="block-transition-rename-name"
                    />
                  </>
                ) : null}
                {hasActive && form.action !== 'rename' ? (
                  <DesignerBanner
                    tone={unfinished > 0 ? 'warning' : 'info'}
                    title={unfinished > 0 ? t('designer.blocks.unfinishedWarning') : t('designer.blocks.archiveNotice')}
                    message={unfinished > 0 ? String(unfinished) : undefined}
                    testID="block-transition-modal-warning"
                  />
                ) : null}
                {form.action !== 'complete' && form.action !== 'rename' ? (
                  <>
                    <DesignerInput
                      label={t('designer.blocks.nextBlockName')}
                      value={form.name}
                      onValueChange={value => setForm(previous => previous ? { ...previous, name: value } : previous)}
                      maxLength={80}
                      testID="block-transition-next-name"
                    />
                    <DesignerInput
                      label={t('designer.blocks.startDate')}
                      value={form.startDate}
                      onValueChange={value => setForm(previous => previous ? { ...previous, startDate: value } : previous)}
                      placeholder="YYYY-MM-DD"
                      autoCapitalize="none"
                      keyboardType="numbers-and-punctuation"
                      testID="block-transition-start-date"
                    />
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('designer.blocks.weekStarts')}</Text>
                    <View style={styles.chipRow}>
                      {weekStartDays().map(day => (
                        <Pressable
                          key={day}
                          accessibilityRole="button"
                          testID={`block-transition-weekday-${day}`}
                          onPress={() => setForm(previous => previous ? { ...previous, weekStart: weekStartDayName(day) } : previous)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: form.weekStart === day ? colors.accent : colors.bgElevated,
                              borderColor: colors.borderSubtle,
                            },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: form.weekStart === day ? colors.onAccent : colors.textPrimary }]}>
                            {day.slice(0, 3)}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('designer.blocks.confirmMaxes')}</Text>
                    <View style={styles.maxRow}>
                      {LIFTS.map(lift => (
                        <DesignerInput
                          key={lift}
                          label={t(LIFT_LABEL[lift])}
                          value={form.maxes[lift]}
                          onValueChange={value => setForm(previous => previous ? { ...previous, maxes: { ...previous.maxes, [lift]: value } } : previous)}
                          keyboardType="decimal-pad"
                          containerStyle={styles.maxField}
                          testID={`block-transition-max-${lift}`}
                        />
                      ))}
                    </View>
                  </>
                ) : null}
              </ScrollView>
              <View style={styles.sheetActions}>
                <DesignerButton
                  label={t('common.cancel')}
                  testID="block-transition-cancel"
                  disabled={pending}
                  onPress={() => {
                    setForm(null)
                    setPreview(null)
                  }}
                  buttonStyle={styles.sheetButton}
                />
                <DesignerButton
                  label={form.action === 'rename' ? t('designer.blocks.saveName') : t('designer.blocks.preview')}
                  variant="primary"
                  testID="block-transition-preview-button"
                  disabled={!validate(form)}
                  onPress={() => setPreview(form)}
                  buttonStyle={styles.sheetButton}
                />
              </View>
            </View>
          ) : null}
        </BottomSheet>
      </Host>

      <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
        <BottomSheet
          index={preview !== null ? 0 : -1}
          snapPoints={['60%']}
          onClose={() => {
            if (!pending) setPreview(null)
          }}
        >
          {preview ? (
            <View testID="block-transition-preview" style={styles.sheet}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('designer.blocks.previewTitle')}</Text>
              <View style={styles.previewList}>
                {previewRows(preview).map(row => (
                  <View key={`${row.key}-${row.value}`} style={styles.previewRow}>
                    <Text style={[styles.previewKey, { color: colors.textMuted }]}>{row.key}</Text>
                    <Text
                      testID={`block-transition-preview-row-${row.key}`}
                      style={[styles.previewValue, { color: colors.textPrimary }, tabularNums]}
                      numberOfLines={1}
                    >
                      {row.value}
                    </Text>
                  </View>
                ))}
              </View>
              {error ? <DesignerBanner tone="danger" title={error} testID="block-transition-error" /> : null}
              <View style={styles.sheetActions}>
                <DesignerButton
                  label={t('common.cancel')}
                  testID="block-transition-preview-back"
                  disabled={pending}
                  onPress={() => setPreview(null)}
                  buttonStyle={styles.sheetButton}
                />
                <DesignerButton
                  label={t('designer.blocks.confirm')}
                  variant="primary"
                  testID="block-transition-confirm"
                  busy={pending}
                  onPress={() => { void submit() }}
                  buttonStyle={styles.sheetButton}
                />
              </View>
            </View>
          ) : null}
        </BottomSheet>
      </Host>
    </DesignerCard>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 23,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    flex: 1,
    minWidth: 110,
  },
  verify: {
    gap: 6,
  },
  verifyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  verifyLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  verifyValue: {
    fontSize: 13,
    flexShrink: 1,
    textAlign: 'right',
  },
  sheet: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetBody: {
    gap: 12,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetButton: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    minHeight: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  maxRow: {
    flexDirection: 'row',
    gap: 8,
  },
  maxField: {
    flex: 1,
  },
  previewList: {
    gap: 8,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  previewKey: {
    fontSize: 13,
    flex: 1,
  },
  previewValue: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
    textAlign: 'right',
  },
})
