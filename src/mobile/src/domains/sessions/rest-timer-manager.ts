import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { IosAuthorizationStatus } from 'expo-notifications'
import { t } from '@/i18n/strings'
import {
  computeRemainingMs,
  getRestTimerState,
  markRestTimerFinished,
  restoreRestTimer,
  setRestRemainingMs,
  useRestTimer,
} from './rest-timer'

const TICK_MS = 250

let handlerInstalled = false

function installNotificationHandler(): void {
  if (handlerInstalled || Platform.OS === 'web') return
  handlerInstalled = true
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  })
}

async function requestPermissionOnce(): Promise<void> {
  if (Platform.OS === 'web') return
  installNotificationHandler()
  try {
    const current = await Notifications.getPermissionsAsync()
    if (current.granted || current.ios?.status === IosAuthorizationStatus.PROVISIONAL) return
    await Notifications.requestPermissionsAsync()
  } catch {
    return
  }
}

async function fireFinishedNotification(): Promise<void> {
  if (Platform.OS === 'web') return
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: t('restTimer.notificationTitle'),
        body: t('restTimer.notificationBody'),
        sound: 'default',
      },
      trigger: null,
    })
  } catch {
    return
  }
}

export function useRestTimerManager(): void {
  const status = useRestTimer().status
  const permissionRequested = useRef(false)
  const notifiedFinishedAt = useRef<number | null>(null)

  useEffect(() => {
    if (status !== 'running') return
    if (permissionRequested.current) return
    permissionRequested.current = true
    void requestPermissionOnce()
  }, [status])

  useEffect(() => {
    void restoreRestTimer()
  }, [])

  useEffect(() => {
    if (status !== 'running') return
    const interval = setInterval(() => {
      const remaining = computeRemainingMs(getRestTimerState())
      setRestRemainingMs(remaining)
      if (remaining <= 0) {
        markRestTimerFinished()
      }
    }, TICK_MS)
    return () => clearInterval(interval)
  }, [status])

  useEffect(() => {
    if (status !== 'finished') return
    const finishedAt = getRestTimerState().finishedAt
    if (finishedAt !== null && notifiedFinishedAt.current === finishedAt) return
    notifiedFinishedAt.current = finishedAt
    void fireFinishedNotification()
  }, [status])
}
