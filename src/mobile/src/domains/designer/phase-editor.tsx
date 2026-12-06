import type { Phase } from '@powerlifting/types'
import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { Host } from '@expo/ui'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { DesignerBanner, DesignerButton, DesignerInput } from './ui'

export interface PhaseEditorState {
  name: string
  intent: string
  startWeek: string
  endWeek: string
  rpeMin: string
  rpeMax: string
  daysPerWeek: string
  notes: string
}

export function emptyPhaseEditor(totalWeeks: number): PhaseEditorState {
  return {
    name: '',
    intent: '',
    startWeek: String(totalWeeks + 1),
    endWeek: String(totalWeeks + 4),
    rpeMin: '6',
    rpeMax: '8',
    daysPerWeek: '4',
    notes: '',
  }
}

export function phaseEditorState(phase: Phase): PhaseEditorState {
  return {
    name: phase.name,
    intent: phase.intent ?? '',
    startWeek: String(phase.start_week ?? 1),
    endWeek: String(phase.end_week ?? 4),
    rpeMin: phase.target_rpe_min != null ? String(phase.target_rpe_min) : '',
    rpeMax: phase.target_rpe_max != null ? String(phase.target_rpe_max) : '',
    daysPerWeek: phase.days_per_week != null ? String(phase.days_per_week) : '',
    notes: phase.notes ?? '',
  }
}

export function optionalNumber(value: string): number | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : undefined
}

export function weekRangeError(startWeek: number | undefined, endWeek: number | undefined): boolean {
  if (startWeek == null || endWeek == null) return false
  return endWeek < startWeek
}

interface PhaseEditorModalProps {
  visible: boolean
  isNew: boolean
  block: string
  initial: PhaseEditorState | null
  onClose: () => void
  onSave: (phase: Phase) => Promise<boolean>
}

function toPhase(state: PhaseEditorState, block: string): Phase | null {
  const name = state.name.trim()
  if (!name) return null
  const startWeek = Number(state.startWeek)
  const endWeek = Number(state.endWeek)
  if (!Number.isInteger(startWeek) || startWeek < 1) return null
  if (!Number.isInteger(endWeek) || endWeek < startWeek) return null
  return {
    name,
    intent: state.intent.trim(),
    start_week: startWeek,
    end_week: endWeek,
    target_rpe_min: optionalNumber(state.rpeMin),
    target_rpe_max: optionalNumber(state.rpeMax),
    days_per_week: optionalNumber(state.daysPerWeek),
    notes: state.notes.trim(),
    block,
  }
}

export function PhaseEditorModal({ visible, isNew, block, initial, onClose, onSave }: PhaseEditorModalProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [state, setState] = useState<PhaseEditorState>(initial ?? emptyPhaseEditor(12))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<StringKey | null>(null)

  function patch(next: Partial<PhaseEditorState>) {
    setState(previous => ({ ...previous, ...next }))
  }

  async function save(block: string) {
    const phase = toPhase(state, block)
    if (!phase) {
      setError('designer.phases.invalid')
      return
    }
    setPending(true)
    setError(null)
    const saved = await onSave(phase)
    setPending(false)
    if (saved) onClose()
  }

  return (
    <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
      <BottomSheet index={visible ? 0 : -1} snapPoints={['85%']} onClose={onClose}>
        <View testID="phase-editor" style={styles.sheet}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {isNew ? t('designer.phases.addTitle') : t('designer.phases.editTitle')}
          </Text>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <DesignerInput
              label={t('designer.fields.name')}
              value={state.name}
              onValueChange={value => patch({ name: value })}
              testID="phase-editor-name"
            />
            <View style={styles.row}>
              <DesignerInput
                label={t('designer.fields.startWeek')}
                value={state.startWeek}
                onValueChange={value => patch({ startWeek: value })}
                keyboardType="number-pad"
                containerStyle={styles.fieldHalf}
                testID="phase-editor-start-week"
              />
              <DesignerInput
                label={t('designer.fields.endWeek')}
                value={state.endWeek}
                onValueChange={value => patch({ endWeek: value })}
                keyboardType="number-pad"
                containerStyle={styles.fieldHalf}
                testID="phase-editor-end-week"
              />
            </View>
            <DesignerInput
              label={t('designer.fields.intent')}
              value={state.intent}
              onValueChange={value => patch({ intent: value })}
              multiline
              testID="phase-editor-intent"
            />
            <View style={styles.row}>
              <DesignerInput
                label={t('designer.fields.rpeMin')}
                value={state.rpeMin}
                onValueChange={value => patch({ rpeMin: value })}
                keyboardType="decimal-pad"
                containerStyle={styles.fieldThird}
                testID="phase-editor-rpe-min"
              />
              <DesignerInput
                label={t('designer.fields.rpeMax')}
                value={state.rpeMax}
                onValueChange={value => patch({ rpeMax: value })}
                keyboardType="decimal-pad"
                containerStyle={styles.fieldThird}
                testID="phase-editor-rpe-max"
              />
              <DesignerInput
                label={t('designer.fields.daysPerWeek')}
                value={state.daysPerWeek}
                onValueChange={value => patch({ daysPerWeek: value })}
                keyboardType="number-pad"
                containerStyle={styles.fieldThird}
                testID="phase-editor-days"
              />
            </View>
            <DesignerInput
              label={t('designer.fields.notes')}
              value={state.notes}
              onValueChange={value => patch({ notes: value })}
              multiline
              testID="phase-editor-notes"
            />
            {error ? <DesignerBanner tone="danger" title={t(error)} testID="phase-editor-error" /> : null}
          </ScrollView>
          <View style={styles.actions}>
            <DesignerButton
              label={t('common.cancel')}
              testID="phase-editor-cancel"
              disabled={pending}
              onPress={onClose}
              buttonStyle={styles.actionButton}
            />
            <DesignerButton
              label={isNew ? t('designer.phases.add') : t('designer.phases.update')}
              variant="primary"
              testID="phase-editor-save"
              busy={pending}
              onPress={() => { void save(block) }}
              buttonStyle={styles.actionButton}
            />
          </View>
        </View>
      </BottomSheet>
    </Host>
  )
}

interface PhaseDeleteConfirmProps {
  visible: boolean
  phaseName: string
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function PhaseDeleteConfirm({ visible, phaseName, pending, onCancel, onConfirm }: PhaseDeleteConfirmProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  return (
    <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
      <BottomSheet index={visible ? 0 : -1} snapPoints={['40%']} onClose={onCancel}>
        <View testID="phase-delete-confirm" style={styles.sheet}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('designer.phases.deleteTitle')}</Text>
          <Text style={[styles.message, { color: colors.textSecondary }]}>
            {t('designer.phases.deleteMessage').replace('{name}', phaseName)}
          </Text>
          <View style={styles.actions}>
            <DesignerButton
              label={t('common.cancel')}
              testID="phase-delete-cancel"
              disabled={pending}
              onPress={onCancel}
              buttonStyle={styles.actionButton}
            />
            <DesignerButton
              label={t('common.yesDelete')}
              variant="danger"
              testID="phase-delete-confirm-button"
              busy={pending}
              onPress={onConfirm}
              buttonStyle={styles.actionButton}
            />
          </View>
        </View>
      </BottomSheet>
    </Host>
  )
}

const styles = StyleSheet.create({
  sheet: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
  },
  body: {
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  fieldHalf: {
    flex: 1,
  },
  fieldThird: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    flex: 1,
  },
})
