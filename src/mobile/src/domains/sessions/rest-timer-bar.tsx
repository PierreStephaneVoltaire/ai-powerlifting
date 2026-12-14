import { useState } from 'react'
import { BottomSheet, Host, Slider } from '@expo/ui'
import type { AndroidSymbol } from 'expo-symbols'
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { GlassSurface } from '@/ui/glass-surface'
import {
  addRestSeconds,
  formatRestMs,
  getRestTimerState,
  pauseRestTimer,
  resetRestTimer,
  resumeRestTimer,
  startRestTimer,
  useRestTimer,
  type RestTimerStatus,
} from './rest-timer'

export const DEFAULT_REST_SECONDS = 120
export const REST_TIMER_STEP_SECONDS = 15
export const REST_TIMER_MIN_SECONDS = 15
export const REST_TIMER_MAX_SECONDS = 600

const REST_PRESETS_SECONDS = [60, 120, 180, 300]

export function toggleRestPlayback(): void {
  const { status, totalSeconds } = getRestTimerState()
  if (status === 'running') {
    pauseRestTimer()
    return
  }
  if (status === 'paused') {
    resumeRestTimer()
    return
  }
  if (status === 'finished') {
    startRestTimer(totalSeconds >= REST_TIMER_MIN_SECONDS ? totalSeconds : DEFAULT_REST_SECONDS)
  }
}

function restTimerProgress(remainingMs: number, totalSeconds: number): number {
  const totalMs = totalSeconds * 1000
  if (totalMs <= 0) return 0
  const elapsedMs = Math.max(0, totalMs - remainingMs)
  return Math.min(1, Math.max(0, elapsedMs / totalMs))
}

function restPlaybackIosIcon(status: RestTimerStatus): 'pause.fill' | 'play.fill' | 'arrow.counterclockwise' {
  if (status === 'running') return 'pause.fill'
  if (status === 'paused') return 'play.fill'
  return 'arrow.counterclockwise'
}

function restPlaybackAndroidIcon(status: RestTimerStatus): AndroidSymbol {
  if (status === 'running') return 'pause'
  if (status === 'paused') return 'play_arrow'
  return 'replay'
}

function restPlaybackAria(status: RestTimerStatus): string {
  if (status === 'finished') return t('restTimer.restartAria')
  if (status === 'running') return t('restTimer.pauseAria')
  return t('restTimer.resumeAria')
}

interface RestBarControlsProps {
  status: RestTimerStatus
  remainingMs: number
  totalSeconds: number
  onOpenConfig: () => void
}

function RestBarControls({ status, remainingMs, totalSeconds, onOpenConfig }: RestBarControlsProps) {
  const colors = useThemeColors()
  const progress = restTimerProgress(remainingMs, totalSeconds)
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('restTimer.configureAria')}
        testID="rest-timer-config"
        onPress={onOpenConfig}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <AppIcon ios="timer" android="timer" size={18} color={colors.textPrimary} />
      </Pressable>
      <View style={styles.barCenter}>
        <Text style={[styles.barTime, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {status === 'finished' ? t('restTimer.finished') : formatRestMs(remainingMs)}
        </Text>
        <View style={[styles.track, { backgroundColor: colors.bgElevated }]}>
          <View
            style={[
              styles.fill,
              {
                backgroundColor: status === 'paused' ? colors.textMuted : colors.accent,
                width: `${progress * 100}%`,
              },
            ]}
          />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('restTimer.minusAria')}
        testID="rest-timer-minus"
        onPress={() => addRestSeconds(-REST_TIMER_STEP_SECONDS)}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <AppIcon ios="minus.circle" android="remove_circle_outline" size={20} color={colors.textPrimary} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={restPlaybackAria(status)}
        testID="rest-timer-play"
        onPress={toggleRestPlayback}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <AppIcon
          ios={restPlaybackIosIcon(status)}
          android={restPlaybackAndroidIcon(status)}
          size={22}
          color={colors.accent}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('restTimer.plusAria')}
        testID="rest-timer-plus"
        onPress={() => addRestSeconds(REST_TIMER_STEP_SECONDS)}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <AppIcon ios="plus.circle" android="add_circle_outline" size={20} color={colors.textPrimary} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status === 'finished' ? t('restTimer.dismissAria') : t('restTimer.resetAria')}
        testID="rest-timer-reset"
        onPress={resetRestTimer}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <AppIcon ios="xmark.circle" android="close" size={20} color={colors.destructive} />
      </Pressable>
    </>
  )
}

export function RestTimerFloatingBar({ testID = 'rest-timer-floating' }: { testID?: string }) {
  const timer = useRestTimer()
  const [configOpen, setConfigOpen] = useState(false)

  const { status, totalSeconds, remainingMs } = timer
  if (status === 'idle') return null

  return (
    <View pointerEvents="box-none" style={styles.floatingWrap}>
      <GlassSurface variant="clear" interactive style={styles.floatingBar}>
        <View testID={testID} style={styles.barRow}>
          <RestBarControls
            status={status}
            remainingMs={remainingMs}
            totalSeconds={totalSeconds}
            onOpenConfig={() => setConfigOpen(true)}
          />
        </View>
      </GlassSurface>
      <RestTimerConfigurator open={configOpen} onDismiss={() => setConfigOpen(false)} />
    </View>
  )
}

export function RestTimerAccessory({
  placement,
  testID = 'rest-timer-accessory',
}: {
  placement: 'regular' | 'inline'
  testID?: string
}) {
  const colors = useThemeColors()
  const timer = useRestTimer()
  const [configOpen, setConfigOpen] = useState(false)

  const { status, totalSeconds, remainingMs } = timer
  if (status === 'idle') return null

  if (placement === 'inline') {
    return (
      <View testID={testID} style={styles.inlineRow}>
        <AppIcon ios="timer" android="timer" size={16} color={colors.textSecondary} />
        <Text style={[styles.inlineTime, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {status === 'finished' ? '0:00' : formatRestMs(remainingMs)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={restPlaybackAria(status)}
          testID="rest-timer-inline-play"
          onPress={toggleRestPlayback}
          style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
        >
          <AppIcon
            ios={restPlaybackIosIcon(status)}
            android={restPlaybackAndroidIcon(status)}
            size={18}
            color={colors.accent}
          />
        </Pressable>
        <RestTimerConfigurator open={configOpen} onDismiss={() => setConfigOpen(false)} />
      </View>
    )
  }

  return (
    <View testID={testID} style={styles.accessoryRow}>
      <RestBarControls
        status={status}
        remainingMs={remainingMs}
        totalSeconds={totalSeconds}
        onOpenConfig={() => setConfigOpen(true)}
      />
      <RestTimerConfigurator open={configOpen} onDismiss={() => setConfigOpen(false)} />
    </View>
  )
}

export function RestTimerConfigurator({ open, onDismiss }: { open: boolean; onDismiss: () => void }) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [draftSeconds, setDraftSeconds] = useState(() => {
    const { status, totalSeconds } = getRestTimerState()
    if (status !== 'idle' && totalSeconds >= REST_TIMER_MIN_SECONDS) return totalSeconds
    return DEFAULT_REST_SECONDS
  })

  return (
    <BottomSheet
      isPresented={open}
      onDismiss={onDismiss}
      snapPoints={['half']}
      contentPadding={0}
      testID="rest-timer-config-sheet"
    >
      <View style={[styles.sheetColumn, { gap: 14 }]}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('restTimer.dialogTitle')}</Text>
        <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>{t('restTimer.quickPresets')}</Text>
        <View style={styles.presetRow}>
          {REST_PRESETS_SECONDS.map(seconds => (
            <Pressable
              key={seconds}
              accessibilityRole="button"
              testID={`rest-timer-preset-${seconds}`}
              onPress={() => setDraftSeconds(seconds)}
              style={({ pressed }) => [
                styles.presetButton,
                {
                  borderColor: draftSeconds === seconds ? colors.accent : colors.borderSubtle,
                  backgroundColor: draftSeconds === seconds ? colors.accent : 'transparent',
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[tabularNums, { color: draftSeconds === seconds ? colors.onAccent : colors.textPrimary, fontWeight: '600' }]}>
                {formatRestMs(seconds * 1000)}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>{t('restTimer.customDuration')}</Text>
        <Text style={[styles.sheetValue, { color: colors.textPrimary }, tabularNums]}>
          {formatRestMs(draftSeconds * 1000)}
        </Text>
        <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} style={styles.sliderHost}>
          <Slider
            value={draftSeconds}
            min={REST_TIMER_MIN_SECONDS}
            max={REST_TIMER_MAX_SECONDS}
            step={REST_TIMER_STEP_SECONDS}
            onValueChange={value => setDraftSeconds(Math.round(value))}
            testID="rest-timer-duration-slider"
          />
        </Host>
        <View style={styles.sheetActions}>
          <View style={styles.sheetActionCell}>
            <Pressable
              accessibilityRole="button"
              testID="rest-timer-config-cancel"
              onPress={onDismiss}
              style={({ pressed }) => [styles.sheetCancel, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 15 }}>{t('common.cancel')}</Text>
            </Pressable>
          </View>
          <View style={styles.sheetActionCell}>
            <Pressable
              accessibilityRole="button"
              testID="rest-timer-config-confirm"
              onPress={() => { startRestTimer(draftSeconds); onDismiss() }}
              style={({ pressed }) => [styles.sheetConfirm, { backgroundColor: colors.accent, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={{ color: colors.onAccent, fontWeight: '600', fontSize: 15 }}>{t('restTimer.start')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </BottomSheet>
  )
}

export function RestTimerBar({ testID = 'rest-timer-bar' }: { testID?: string }) {
  const timer = useRestTimer()
  const [configOpen, setConfigOpen] = useState(false)
  const colors = useThemeColors()

  if (timer.status === 'idle') {
    return (
      <View style={styles.idleWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('restTimer.startAria')}
          testID="rest-timer-start"
          onPress={() => setConfigOpen(true)}
          style={({ pressed }) => [
            styles.idleTrigger,
            { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <AppIcon ios="timer" android="timer" size={16} color={colors.accent} />
          <Text style={[styles.idleText, { color: colors.textPrimary }]}>{t('restTimer.start')}</Text>
          <Text style={[styles.idleValue, { color: colors.textSecondary }, tabularNums]}>
            {formatRestMs(DEFAULT_REST_SECONDS * 1000)}
          </Text>
        </Pressable>
        <RestTimerConfigurator open={configOpen} onDismiss={() => setConfigOpen(false)} />
      </View>
    )
  }

  return <RestTimerFloatingBar testID={testID} />
}

const styles = StyleSheet.create({
  floatingWrap: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  floatingBar: {
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  barCenter: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    paddingHorizontal: 4,
  },
  barTime: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
  },
  iconButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  inlineTime: {
    fontSize: 14,
    fontWeight: '700',
    minWidth: 40,
  },
  accessoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  sheetColumn: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  sliderHost: {
    height: 44,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetActionCell: {
    flex: 1,
  },
  sheetCancel: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  sheetConfirm: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  sheetValue: {
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  presetWrap: {
    flex: 1,
  },
  idleWrap: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  idleTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  idleText: {
    fontSize: 14,
    fontWeight: '600',
  },
  idleValue: {
    marginLeft: 'auto',
    fontSize: 13,
  },
})
