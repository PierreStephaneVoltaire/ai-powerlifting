import { useCallback, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import {
  addRestSeconds,
  formatRestMs,
  pauseRestTimer,
  resetRestTimer,
  resumeRestTimer,
  startRestTimer,
  useRestTimer,
} from './rest-timer'

export const DEFAULT_REST_SECONDS = 120
export const REST_TIMER_STEP_SECONDS = 15
const REST_TIMER_MIN_SECONDS = 15
const REST_TIMER_MAX_SECONDS = 600

export function RestTimerBar({ testID = 'rest-timer-bar' }: { testID?: string }) {
  const colors = useThemeColors()
  const timer = useRestTimer()
  const [configOpen, setConfigOpen] = useState(false)
  const [draftSeconds, setDraftSeconds] = useState(DEFAULT_REST_SECONDS)

  const { status, totalSeconds, remainingMs } = timer

  const openConfig = useCallback(() => {
    setDraftSeconds(totalSeconds >= REST_TIMER_MIN_SECONDS ? totalSeconds : DEFAULT_REST_SECONDS)
    setConfigOpen(true)
  }, [totalSeconds])

  const closeConfig = useCallback(() => {
    setConfigOpen(false)
  }, [])

  const decrementDraft = useCallback(() => {
    setDraftSeconds(previous => Math.max(REST_TIMER_MIN_SECONDS, previous - REST_TIMER_STEP_SECONDS))
  }, [])

  const incrementDraft = useCallback(() => {
    setDraftSeconds(previous => Math.min(REST_TIMER_MAX_SECONDS, previous + REST_TIMER_STEP_SECONDS))
  }, [])

  const confirmConfig = useCallback(() => {
    startRestTimer(draftSeconds)
    setConfigOpen(false)
  }, [draftSeconds])

  const togglePlay = useCallback(() => {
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
  }, [status, totalSeconds])

  const subtractStep = useCallback(() => {
    addRestSeconds(-REST_TIMER_STEP_SECONDS)
  }, [])

  const addStep = useCallback(() => {
    addRestSeconds(REST_TIMER_STEP_SECONDS)
  }, [])

  const dismiss = useCallback(() => {
    resetRestTimer()
  }, [])

  const totalMs = totalSeconds * 1000
  const elapsedMs = Math.max(0, totalMs - remainingMs)
  const progress = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0
  const progressColor = status === 'finished' ? colors.accent : status === 'paused' ? colors.textMuted : colors.accent
  const statusLabel =
    status === 'finished'
      ? t('restTimer.finished')
      : status === 'paused'
        ? t('restTimer.paused')
        : t('restTimer.resting')
  const playAria =
    status === 'finished'
      ? t('restTimer.restartAria')
      : status === 'running'
        ? t('restTimer.pauseAria')
        : t('restTimer.resumeAria')

  return (
    <>
      {status === 'idle' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('restTimer.startAria')}
          testID="rest-timer-start"
          onPress={openConfig}
          style={({ pressed }) => [
            styles.trigger,
            { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <View style={[styles.triggerDot, { backgroundColor: colors.accent }]} />
          <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>
            {t('restTimer.start')}
          </Text>
          <Text style={[styles.triggerValue, { color: colors.textSecondary }, tabularNums]}>
            {formatRestMs(DEFAULT_REST_SECONDS * 1000)}
          </Text>
        </Pressable>
      ) : (
        <View
          testID={testID}
          style={[styles.bar, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('restTimer.configureAria')}
            testID="rest-timer-config"
            onPress={openConfig}
            style={({ pressed }) => [styles.mainArea, { opacity: pressed ? 0.85 : 1 }]}
          >
            <View style={styles.textColumn}>
              <View style={styles.textRow}>
                <Text style={[styles.statusLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                  {statusLabel}
                </Text>
                <Text style={[styles.timeText, { color: progressColor }, tabularNums]} numberOfLines={1}>
                  {formatRestMs(remainingMs)}
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.bgElevated }]}>
                <View
                  style={[
                    styles.fill,
                    { backgroundColor: progressColor, width: `${progress * 100}%` },
                  ]}
                />
              </View>
              <Text style={[styles.statusMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                {status === 'finished' ? t('restTimer.dismissHint') : `${formatRestMs(totalMs)} · ${t('restTimer.total')}`}
              </Text>
            </View>
          </Pressable>

          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('restTimer.minusAria')}
              testID="rest-timer-minus"
              onPress={subtractStep}
              style={({ pressed }) => [
                styles.controlButton,
                { backgroundColor: colors.bgElevated, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: '700' }}>−</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playAria}
              testID="rest-timer-play"
              onPress={togglePlay}
              style={({ pressed }) => [
                styles.playButton,
                { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
                {status === 'finished' ? '↺' : status === 'running' ? '❚❚' : '▶'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('restTimer.plusAria')}
              testID="rest-timer-plus"
              onPress={addStep}
              style={({ pressed }) => [
                styles.controlButton,
                { backgroundColor: colors.bgElevated, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: '700' }}>+</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={status === 'finished' ? t('restTimer.dismissAria') : t('restTimer.resetAria')}
              testID="rest-timer-reset"
              onPress={dismiss}
              style={({ pressed }) => [
                styles.controlButton,
                { backgroundColor: colors.bgElevated, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={{ color: colors.destructive, fontSize: 15, fontWeight: '700' }}>✕</Text>
            </Pressable>
          </View>
        </View>
      )}

      <Modal
        visible={configOpen}
        transparent
        animationType="fade"
        onRequestClose={closeConfig}
      >
        <View style={styles.dialogBackdrop}>
          <View style={[styles.dialogCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>{t('restTimer.dialogTitle')}</Text>
            <View style={styles.dialogRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('restTimer.minusAria')}
                onPress={decrementDraft}
                style={({ pressed }) => [
                  styles.dialogButton,
                  { backgroundColor: colors.bgElevated, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>−</Text>
              </Pressable>
              <View style={[styles.dialogValue, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                <Text style={[styles.dialogValueText, { color: colors.textPrimary }, tabularNums]}>
                  {formatRestMs(draftSeconds * 1000)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('restTimer.plusAria')}
                onPress={incrementDraft}
                style={({ pressed }) => [
                  styles.dialogButton,
                  { backgroundColor: colors.bgElevated, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>+</Text>
              </Pressable>
            </View>
            <View style={styles.dialogActions}>
              <Pressable
                accessibilityRole="button"
                onPress={closeConfig}
                style={({ pressed }) => [styles.dialogAction, { opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={{ color: colors.textSecondary, fontSize: 15, fontWeight: '600' }}>{t('common.cancel')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="rest-timer-config-confirm"
                onPress={confirmConfig}
                style={({ pressed }) => [
                  styles.dialogActionPrimary,
                  { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>{t('restTimer.start')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  trigger: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  triggerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  triggerValue: {
    marginLeft: 'auto',
    fontSize: 13,
  },
  bar: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mainArea: {
    flex: 1,
    minWidth: 0,
  },
  textColumn: {
    gap: 5,
  },
  textRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusLabel: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  timeText: {
    fontSize: 15,
    fontWeight: '700',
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
  statusMeta: {
    fontSize: 11,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  controlButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 11, 16, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 16,
  },
  dialogTitle: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  dialogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  dialogButton: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogValue: {
    minWidth: 120,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 14,
    alignItems: 'center',
  },
  dialogValueText: {
    fontSize: 30,
    fontWeight: '700',
  },
  dialogActions: {
    flexDirection: 'row',
    gap: 10,
  },
  dialogAction: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogActionPrimary: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
