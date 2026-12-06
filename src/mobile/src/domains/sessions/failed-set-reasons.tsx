import type { FailedSetReason } from '@powerlifting/types'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import {
  FAILED_SET_REASON_LABEL_KEYS,
  FAILED_SET_REASON_VALUES,
  uniqueFailedSetReasons,
} from './set-status-model'

export interface FailedSetReasonsEditorProps {
  exerciseIndex: number
  setIndex: number
  initialReasons: FailedSetReason[]
  onSave: (exerciseIndex: number, setIndex: number, reasons: FailedSetReason[]) => void
  onCancel: () => void
}

export function FailedSetReasonsEditor({
  exerciseIndex,
  setIndex,
  initialReasons,
  onSave,
  onCancel,
}: FailedSetReasonsEditorProps) {
  const colors = useThemeColors()
  const [draft, setDraft] = useState<FailedSetReason[]>(initialReasons)

  const toggleReason = (reason: FailedSetReason) => {
    setDraft(previous =>
      previous.includes(reason)
        ? previous.filter(item => item !== reason)
        : [...previous, reason],
    )
  }

  const save = () => {
    onSave(exerciseIndex, setIndex, uniqueFailedSetReasons(draft))
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {`${t('sessions.failureReasons.title')} ${setIndex + 1}`}
          </Text>
          <ScrollView contentContainerStyle={styles.chipWrap}>
            {FAILED_SET_REASON_VALUES.map(reason => {
              const selected = draft.includes(reason)
              return (
                <Pressable
                  key={reason}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  testID={`failed-set-reason-${reason}`}
                  onPress={() => { toggleReason(reason) }}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.accentBlueDim : colors.bgElevated,
                      borderColor: selected ? colors.accent : colors.borderSubtle,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected ? colors.accent : colors.textSecondary,
                      fontSize: 13,
                      fontWeight: selected ? '700' : '500',
                    }}
                  >
                    {t(FAILED_SET_REASON_LABEL_KEYS[reason])}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={onCancel}
              style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 15, fontWeight: '600' }}>
                {t('common.cancel')}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              testID="failed-set-reasons-save"
              disabled={draft.length === 0}
              onPress={save}
              style={({ pressed }) => [
                styles.action,
                {
                  backgroundColor: colors.accent,
                  opacity: draft.length === 0 ? 0.5 : pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
                {t('common.save')}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 11, 16, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 38,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  action: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
})