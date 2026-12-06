import { useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { IosAuthorizationStatus } from 'expo-notifications'
import {
  getRestTimerState,
  reconcileRestTimer,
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

export function useRestTimerManager(): void {
  const status = useRestTimer().status
  const permissionRequested = useRef(false)

  useEffect(() => {
    if (status !== 'running') return
    if (permissionRequested.current) return
    permissionRequested.current = true
    void requestPermissionOnce()
  }, [status])

  useEffect(() => {
    void (async () => {
      await restoreRestTimer()
      reconcileRestTimer()
    })()
  }, [])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') return
      reconcileRestTimer()
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (status !== 'running') return
    const interval = setInterval(() => {
      const current = getRestTimerState()
      if (current.status !== 'running' || current.deadlineMs === null) return
      const remaining = Math.max(0, current.deadlineMs - Date.now())
      setRestRemainingMs(remaining)
      if (remaining <= 0) {
        reconcileRestTimer()
      }
    }, TICK_MS)
    return () => clearInterval(interval)
  }, [status])
}
