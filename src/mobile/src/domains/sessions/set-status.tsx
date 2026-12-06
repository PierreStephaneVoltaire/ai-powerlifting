import type { SetStatus } from '@powerlifting/types'
import { useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, type ThemeColors } from '@/theme/colors'
import { SET_STATUS_LABEL_KEYS, SET_STATUS_ORDER, displaySetStatus } from './set-status-model'

export interface SetStatusChipProps {
  exerciseIndex: number
  setIndex: number
  status: SetStatus
  sessionCompleted: boolean
  disabled: boolean
  onStatusChange: (exerciseIndex: number, setIndex: number, status: SetStatus) => void
  onRequestReasons: (exerciseIndex: number, setIndex: number) => void
}

function statusPalette(status: SetStatus, colors: ThemeColors): { background: string; text: string } {
  if (status === 'completed') return { background: colors.statusCompletedDim, text: colors.statusCompleted }
  if (status === 'failed') return { background: colors.statusFailedDim, text: colors.statusFailed }
  if (status === 'skipped') return { background: colors.statusSkippedDim, text: colors.statusSkipped }
  return { background: colors.bgElevated, text: colors.textMuted }
}

export function SetStatusChip({
  exerciseIndex,
  setIndex,
  status,
  sessionCompleted,
  disabled,
  onStatusChange,
  onRequestReasons,
}: SetStatusChipProps) {
  const colors = useThemeColors()
  const [menuOpen, setMenuOpen] = useState(false)
  const shownStatus = displaySetStatus(status, sessionCompleted)
  const palette = statusPalette(shownStatus, colors)

  const openMenu = () => {
    setMenuOpen(true)
  }

  const closeMenu = () => {
    setMenuOpen(false)
  }

  const chooseStatus = (option: SetStatus) => {
    closeMenu()
    onStatusChange(exerciseIndex, setIndex, option)
    if (option === 'failed') onRequestReasons(exerciseIndex, setIndex)
  }

  return (
    <View style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('sessions.setStatus.label')} ${setIndex + 1}: ${t(SET_STATUS_LABEL_KEYS[shownStatus])}`}
        testID={`set-status-${exerciseIndex}-${setIndex}`}
        disabled={disabled}
        onPress={openMenu}
        style={({ pressed }) => [
          styles.chip,
          { backgroundColor: palette.background, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        ]}
      >
        <Text style={[styles.chipText, { color: palette.text }]}>
          {t(SET_STATUS_LABEL_KEYS[shownStatus])}
        </Text>
      </Pressable>

      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={closeMenu}
      >
        <View style={styles.backdrop}>
          <View style={[styles.menuCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.menuTitle, { color: colors.textSecondary }]}>
              {`${t('sessions.setStatus.label')} ${setIndex + 1}`}
            </Text>
            {SET_STATUS_ORDER.map(option => {
              const optionPalette = statusPalette(option, colors)
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  testID={`set-status-option-${option}`}
                  onPress={() => { chooseStatus(option) }}
                  style={({ pressed }) => [
                    styles.menuItem,
                    { backgroundColor: optionPalette.background, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={[styles.menuItemText, { color: optionPalette.text }]}>
                    {t(SET_STATUS_LABEL_KEYS[option])}
                  </Text>
                </Pressable>
              )
            })}
            {status === 'failed' ? (
              <Pressable
                accessibilityRole="button"
                testID="set-status-edit-reasons"
                onPress={() => { closeMenu(); onRequestReasons(exerciseIndex, setIndex) }}
                style={({ pressed }) => [
                  styles.menuItem,
                  { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.menuItemText, { color: colors.accent }]}>
                  {t('sessions.failureReasons.edit')}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={closeMenu}
              style={({ pressed }) => [styles.cancelButton, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 15, fontWeight: '600' }}>
                {t('common.cancel')}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    flexShrink: 0,
  },
  chip: {
    minHeight: 30,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 11, 16, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  menuCard: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  menuTitle: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  menuItem: {
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '700',
  },
  cancelButton: {
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
})