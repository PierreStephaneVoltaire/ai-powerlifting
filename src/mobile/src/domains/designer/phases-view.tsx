import type { Phase, Program } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Stack, router } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { MenuView } from '@expo/ui/community/menu'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { DropdownSelect } from '@/ui/dropdown-select'
import { AppIcon } from '@/ui/app-icon'
import { ToolbarButton } from '@/ui/toolbar-actions'
import { blockName } from '@/domains/biometrics'
import { designerFetchProgram, updatePhases } from './api'
import { phaseColor } from './dates'
import {
  emptyPhaseEditor,
  PhaseDeleteConfirm,
  PhaseEditorModal,
  phaseEditorState,
  type PhaseEditorState,
} from './phase-editor'
import { DesignerBanner, DesignerButton, DesignerCard } from './ui'

const DEFAULT_BLOCK = 'current'

function phaseBlock(phase: Phase): string {
  return phase.block ?? DEFAULT_BLOCK
}

function overlaps(phase: Phase, others: Phase[], skipName: string | null): boolean {
  return others.some(candidate => {
    if (candidate.name === skipName) return false
    if (phaseBlock(candidate) !== phaseBlock(phase)) return false
    return !(phase.end_week < candidate.start_week || phase.start_week > candidate.end_week)
  })
}

export function DesignerPhasesView() {
  const colors = useThemeColors()
  const { readOnly, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [block, setBlock] = useState(DEFAULT_BLOCK)
  const [editor, setEditor] = useState<{ initial: PhaseEditorState; isNew: boolean; editName: string | null } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Phase | null>(null)
  const [saving, setSaving] = useState(false)
  const [banner, setBanner] = useState<StringKey | null>(null)

  const reload = useCallback(async () => {
    setReloadKey(previous => previous + 1)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const result = await designerFetchProgram()
        if (active) setProgram(result)
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  const blockOptions = useMemo(() => {
    const blocks = new Set<string>([DEFAULT_BLOCK])
    for (const phase of program?.phases ?? []) blocks.add(phaseBlock(phase))
    for (const session of program?.sessions ?? []) blocks.add(session.block ?? DEFAULT_BLOCK)
    return Array.from(blocks)
  }, [program])

  const activeBlock = blockOptions.includes(block) ? block : DEFAULT_BLOCK

  const phases = useMemo(
    () => (program?.phases ?? [])
      .filter(phase => phaseBlock(phase) === activeBlock)
      .sort((a, b) => a.start_week - b.start_week),
    [program, activeBlock],
  )

  const totalWeeks = useMemo(() => {
    if (phases.length === 0) return 12
    return Math.max(...phases.map(phase => phase.end_week))
  }, [phases])

  function openAdd() {
    setEditor({ initial: emptyPhaseEditor(totalWeeks), isNew: true, editName: null })
  }

  function openEdit(phase: Phase) {
    setEditor({ initial: phaseEditorState(phase), isNew: false, editName: phase.name })
  }

  function closeEditor() {
    setEditor(null)
  }

  async function savePhase(phase: Phase): Promise<boolean> {
    if (!editor) return false
    if (overlaps(phase, phases, editor.isNew ? null : editor.editName)) {
      setBanner('designer.phases.overlapError')
      return false
    }
    setBanner(null)
    setSaving(true)
    try {
      const next = editor.isNew
        ? [...phases, phase]
        : phases.map(candidate => (candidate.name === editor.editName ? phase : candidate))
      next.sort((a, b) => a.start_week - b.start_week)
      await updatePhases(next, activeBlock)
      await reload()
      return true
    } catch {
      setBanner('designer.phases.saveFailed')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setSaving(true)
    try {
      const next = phases.filter(phase => phase.name !== deleteTarget.name)
      await updatePhases(next, activeBlock)
      setDeleteTarget(null)
      setBanner('designer.phases.deleted')
      await reload()
    } catch {
      setBanner('designer.phases.saveFailed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]} testID="designer-phases-view">
      <Stack.Toolbar placement="right">
        {!readOnly && !loading && !error ? (
          <ToolbarButton
            icon="plus"
            androidIcon="add"
            label={t('designer.phases.add')}
            onPress={openAdd}
          />
        ) : null}
      </Stack.Toolbar>
      <ScrollView contentContainerStyle={styles.scroll} contentInsetAdjustmentBehavior="automatic">
        {readOnly ? <DesignerBanner tone="info" title={t('designer.readOnly')} testID="designer-phases-read-only" /> : null}
        {banner ? <DesignerBanner tone="warning" title={t(banner)} testID="designer-phases-banner" /> : null}
        {blockOptions.length > 1 ? (
          <DropdownSelect
            label={t('designer.blocks.blockLabel')}
            value={activeBlock}
            options={blockOptions.map(value => ({
              value,
              label: value === DEFAULT_BLOCK ? t('designer.blocks.currentBlock') : blockName(program, value),
            }))}
            onChange={setBlock}
            testID="designer-phases-block-select"
          />
        ) : null}
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : null}
        {error ? (
          <DesignerBanner tone="danger" title={t('designer.loadFailed')} testID="designer-phases-error" />
        ) : null}
        {!loading && !error ? (
          phases.length === 0 ? (
            <DesignerCard testID="designer-phases-empty">
              <Text style={[styles.empty, { color: colors.textSecondary }]}>{t('designer.phases.empty')}</Text>
            </DesignerCard>
          ) : (
            <View style={styles.list}>
              {phases.map(phase => (
                <DesignerCard key={phase.name} testID={`designer-phase-${phase.name}`} style={styles.phaseCard}>
                  <View style={styles.phaseHead}>
                    <View style={[styles.phaseDot, { backgroundColor: phaseColor(phase, phases) }]} />
                    <View style={styles.phaseHeadText}>
                      <Text style={[styles.phaseName, { color: colors.textPrimary }]}>{phase.name}</Text>
                      <Text style={[styles.phaseMeta, { color: colors.textSecondary }, tabularNums]}>
                        {`W${phase.start_week} - W${phase.end_week}`}
                        {phase.target_rpe_min != null && phase.target_rpe_max != null
                          ? ` · RPE ${phase.target_rpe_min}-${phase.target_rpe_max}`
                          : ''}
                        {phase.days_per_week != null ? ` · ${phase.days_per_week}x/week` : ''}
                      </Text>
                      {phase.intent ? (
                        <Text style={[styles.phaseIntent, { color: colors.textSecondary }]}>{phase.intent}</Text>
                      ) : null}
                    </View>
                  </View>
                  <View style={styles.phaseActions}>
                    <DesignerButton
                      label={t('designer.phases.sessions')}
                      testID={`designer-phase-sessions-${phase.name}`}
                      onPress={() => {
                        router.push({ pathname: '/designer/sessions', params: { week: String(phase.start_week) } })
                      }}
                      buttonStyle={styles.phaseButton}
                    />
                    <DesignerButton
                      label={t('common.edit')}
                      testID={`designer-phase-edit-${phase.name}`}
                      disabled={readOnly}
                      onPress={() => { openEdit(phase) }}
                      buttonStyle={styles.phaseButton}
                    />
                    {!readOnly ? (
                      <MenuView
                        title={phase.name}
                        actions={[{ id: 'delete', title: t('designer.phases.deleteTitle'), attributes: { destructive: true } }]}
                        onPressAction={() => { setDeleteTarget(phase) }}
                        testID={`designer-phase-menu-${phase.name}`}
                      >
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('sessions.moreActions')}
                          hitSlop={8}
                          style={({ pressed }) => [styles.phaseMenuButton, { opacity: pressed ? 0.7 : 1 }]}
                        >
                          <AppIcon ios="ellipsis.circle" android="more_horiz" size={20} color={colors.accent} />
                        </Pressable>
                      </MenuView>
                    ) : null}
                  </View>
                </DesignerCard>
              ))}
            </View>
          )
        ) : null}
      </ScrollView>

      {editor ? (
        <PhaseEditorModal
          key={editor.initial.name + String(editor.isNew)}
          visible
          isNew={editor.isNew}
          block={activeBlock}
          initial={editor.initial}
          onClose={closeEditor}
          onSave={savePhase}
        />
      ) : null}
      <PhaseDeleteConfirm
        visible={deleteTarget !== null}
        phaseName={deleteTarget?.name ?? ''}
        pending={saving}
        onCancel={() => { setDeleteTarget(null) }}
        onConfirm={() => { void confirmDelete() }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scroll: {
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    flex: 1,
  },
  backButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    fontSize: 14,
    fontWeight: '600',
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
  center: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  empty: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  list: {
    gap: 10,
  },
  phaseCard: {
    gap: 12,
  },
  phaseHead: {
    flexDirection: 'row',
    gap: 10,
  },
  phaseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 6,
  },
  phaseHeadText: {
    flex: 1,
    gap: 2,
  },
  phaseName: {
    fontSize: 16,
    fontWeight: '600',
  },
  phaseMeta: {
    fontSize: 13,
  },
  phaseIntent: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  phaseActions: {
    flexDirection: 'row',
    gap: 8,
  },
  phaseMenuButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseButton: {
    flex: 1,
  },
})
