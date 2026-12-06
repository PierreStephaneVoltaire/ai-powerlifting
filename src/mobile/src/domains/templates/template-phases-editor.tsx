import type { TemplatePhase } from '@powerlifting/types'
import { useState } from 'react'
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ActionButton, NumericField, SCREEN_RADIUS, SectionHeading, cardStyle } from './templates-ui'
import { clampRpe, parseNumberInput } from './templates-model'

interface PhaseForm {
  name: string
  week_start: string
  week_end: string
  target_rpe_min: string
  target_rpe_max: string
  intent: string
}

const EMPTY_PHASE_FORM: PhaseForm = {
  name: '',
  week_start: '1',
  week_end: '4',
  target_rpe_min: '',
  target_rpe_max: '',
  intent: '',
}

function phaseToForm(phase: TemplatePhase): PhaseForm {
  return {
    name: phase.name,
    week_start: String(phase.week_start ?? 1),
    week_end: String(phase.week_end ?? 4),
    target_rpe_min: phase.target_rpe_min != null ? String(phase.target_rpe_min) : '',
    target_rpe_max: phase.target_rpe_max != null ? String(phase.target_rpe_max) : '',
    intent: phase.intent ?? '',
  }
}

function formToPhase(form: PhaseForm): TemplatePhase {
  return {
    name: form.name.trim() || 'Unnamed',
    week_start: parseNumberInput(form.week_start, 1),
    week_end: parseNumberInput(form.week_end, 4),
    ...(form.target_rpe_min.trim() ? { target_rpe_min: clampRpe(Number(form.target_rpe_min)) } : {}),
    ...(form.target_rpe_max.trim() ? { target_rpe_max: clampRpe(Number(form.target_rpe_max)) } : {}),
    intent: form.intent.trim(),
  }
}

function nextPhaseWeeks(phases: TemplatePhase[]): { start: number; end: number } {
  if (phases.length === 0) return { start: 1, end: 4 }
  const start = Math.max(...phases.map(phase => phase.week_end)) + 1
  return { start, end: start + 3 }
}
export function TemplatePhasesEditor({
  phases,
  onChange,
  disabled = false,
}: {
  phases: TemplatePhase[]
  onChange: (phases: TemplatePhase[]) => void
  disabled?: boolean
}) {
  const colors = useThemeColors()
  const [form, setForm] = useState<PhaseForm | null>(null)
  const [editingIndex, setEditingIndex] = useState(-1)

  const openNew = () => {
    const weeks = nextPhaseWeeks(phases)
    setForm({ ...EMPTY_PHASE_FORM, week_start: String(weeks.start), week_end: String(weeks.end) })
    setEditingIndex(-1)
  }

  const openEdit = (phase: TemplatePhase, index: number) => {
    setForm(phaseToForm(phase))
    setEditingIndex(index)
  }

  const close = () => {
    setForm(null)
    setEditingIndex(-1)
  }

  const save = () => {
    if (!form) return
    const phase = formToPhase(form)
    const updated = [...phases]
    if (editingIndex >= 0) {
      updated[editingIndex] = phase
    } else {
      updated.push(phase)
    }
    updated.sort((a, b) => a.week_start - b.week_start)
    onChange(updated)
    close()
  }

  const remove = (name: string) => {
    Alert.alert(t('templates.deletePhaseTitle'), t('templates.deletePhaseBody', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: () => onChange(phases.filter(phase => phase.name !== name)),
      },
    ])
  }

  const sorted = [...phases].sort((a, b) => a.week_start - b.week_start)

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <SectionHeading title={t('templates.phasesHeading')} testID="template-phases-heading" />
        <ActionButton label={t('templates.addPhase')} testID="template-phase-add" onPress={openNew} disabled={disabled} />
      </View>
      {sorted.length === 0 ? (
        <View style={[cardStyle(colors), styles.emptyCard]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
            {t('templates.noPhases')}
          </Text>
        </View>
      ) : (
        sorted.map((phase, index) => (
          <View
            key={`${phase.name}-${index}`}
            style={[cardStyle(colors), styles.phaseCard]}
            testID={`template-phase-row-${index}`}
          >
            <View style={styles.phaseHeader}>
              <Text style={[styles.phaseName, { color: colors.textPrimary }]} numberOfLines={1}>
                {phase.name}
              </Text>
              <View style={styles.phaseActions}>
                <ActionButton
                  label={t('common.edit')}
                  testID={`template-phase-edit-${index}`}
                  onPress={() => openEdit(phase, index)}
                  disabled={disabled}
                />
                <ActionButton
                  label={t('common.delete')}
                  testID={`template-phase-delete-${index}`}
                  destructive
                  onPress={() => remove(phase.name)}
                  disabled={disabled}
                />
              </View>
            </View>
            <Text style={[styles.phaseMeta, { color: colors.textSecondary }]}>
              {t('templates.phaseWeekRange', { start: phase.week_start, end: phase.week_end })}
            </Text>
            {phase.target_rpe_min != null && phase.target_rpe_max != null ? (
              <Text style={[styles.phaseMeta, { color: colors.textSecondary }]}>
                {t('templates.phaseRpeRange', { min: phase.target_rpe_min, max: phase.target_rpe_max })}
              </Text>
            ) : null}
            {phase.intent ? (
              <Text style={[styles.phaseIntent, { color: colors.textMuted }]}>{phase.intent}</Text>
            ) : null}
          </View>
        ))
      )}

      <Modal visible={form != null} animationType="slide" transparent onRequestClose={close}>
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            style={styles.modalBackdropPress}
            onPress={close}
          />
          <View style={[styles.modalSheet, { backgroundColor: colors.bgSurface }]} testID="template-phase-modal">
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
              {editingIndex >= 0 ? t('templates.editPhase') : t('templates.addPhaseTitle')}
            </Text>
            {form ? (
              <View style={styles.modalBody}>
                <NumericField
                  label={t('templates.nameLabel')}
                  value={form.name}
                  onChange={value => setForm(current => (current ? { ...current, name: value } : current))}
                  testID="template-phase-name"
                />
                <View style={styles.modalRow}>
                  <NumericField
                    label={t('templates.weekStartLabel')}
                    value={form.week_start}
                    onChange={value =>
                      setForm(current => (current ? { ...current, week_start: value.replace(/[^\d]/g, '') } : current))
                    }
                    testID="template-phase-week-start"
                  />
                  <NumericField
                    label={t('templates.weekEndLabel')}
                    value={form.week_end}
                    onChange={value =>
                      setForm(current => (current ? { ...current, week_end: value.replace(/[^\d]/g, '') } : current))
                    }
                    testID="template-phase-week-end"
                  />
                </View>
                <View style={styles.modalRow}>
                  <NumericField
                    label={t('templates.rpeMinLabel')}
                    value={form.target_rpe_min}
                    onChange={value =>
                      setForm(current => (current ? { ...current, target_rpe_min: value.replace(/[^\d.]/g, '') } : current))
                    }
                    testID="template-phase-rpe-min"
                  />
                  <NumericField
                    label={t('templates.rpeMaxLabel')}
                    value={form.target_rpe_max}
                    onChange={value =>
                      setForm(current => (current ? { ...current, target_rpe_max: value.replace(/[^\d.]/g, '') } : current))
                    }
                    testID="template-phase-rpe-max"
                  />
                </View>
                <NumericField
                  label={t('templates.intentLabel')}
                  value={form.intent}
                  onChange={value => setForm(current => (current ? { ...current, intent: value } : current))}
                  testID="template-phase-intent"
                  multiline
                />
                <View style={styles.modalActions}>
                  <ActionButton label={t('common.cancel')} testID="template-phase-cancel" onPress={close} />
                  <ActionButton
                    label={editingIndex >= 0 ? t('templates.updatePhase') : t('templates.addPhaseButton')}
                    testID="template-phase-save"
                    prominent
                    onPress={save}
                  />
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  emptyCard: {
    alignItems: 'center',
  },
  phaseCard: {
    gap: 4,
  },
  phaseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  phaseName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  phaseActions: {
    flexDirection: 'row',
    gap: 6,
  },
  phaseMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  phaseIntent: {
    fontSize: 13,
    lineHeight: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalBackdropPress: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalSheet: {
    borderTopLeftRadius: SCREEN_RADIUS,
    borderTopRightRadius: SCREEN_RADIUS,
    padding: 16,
    paddingBottom: 32,
    gap: 12,
    maxHeight: '85%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalBody: {
    gap: 12,
  },
  modalRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
})
