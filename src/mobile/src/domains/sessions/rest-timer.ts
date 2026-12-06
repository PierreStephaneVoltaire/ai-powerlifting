import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { SchedulableTriggerInputTypes } from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { t } from '@/i18n/strings'

export type RestTimerStatus = 'idle' | 'running' | 'paused' | 'finished'

export interface RestTimerState {
  status: RestTimerStatus
  totalSeconds: number
  remainingMs: number
  deadlineMs: number | null
  pausedRemainingMs: number | null
  finishedAt: number | null
  notificationId: string | null
}

export const REST_TIMER_STORAGE_KEY = 'sessions.restTimer'

const IDLE_STATE: RestTimerState = {
  status: 'idle',
  totalSeconds: 0,
  remainingMs: 0,
  deadlineMs: null,
  pausedRemainingMs: null,
  finishedAt: null,
  notificationId: null,
}

let state: RestTimerState = IDLE_STATE
const listeners = new Set<() => void>()
let persisting = false
let persistQueued = false
let lastPersisted: string | null = null
let hydrated = false

export function clampSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 60
  return Math.max(5, Math.min(60 * 60, Math.round(seconds)))
}

export function computeRemainingMs(current: RestTimerState, now: number = Date.now()): number {
  if (current.status === 'idle') return 0
  if (current.status === 'finished') return 0
  if (current.status === 'paused') return Math.max(0, current.pausedRemainingMs ?? 0)
  if (current.status === 'running') {
    if (current.deadlineMs === null) return current.remainingMs
    return Math.max(0, current.deadlineMs - now)
  }
  return 0
}

export function formatRestMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function setState(next: RestTimerState): void {
  state = next
  listeners.forEach(listener => listener())
  void persistRestTimer(next)
}

export function getRestTimerState(): RestTimerState {
  return state
}

export function subscribeRestTimer(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useRestTimer(): RestTimerState {
  return useSyncExternalStore(subscribeRestTimer, getRestTimerState, getRestTimerState)
}

async function cancelScheduledDeadlineNotification(notificationId: string | null): Promise<void> {
  if (Platform.OS === 'web' || notificationId === null) return
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId)
  } catch {
    return
  }
}

function cancelExistingDeadlineNotification(): void {
  if (state.notificationId === null) return
  void cancelScheduledDeadlineNotification(state.notificationId)
}

async function scheduleDeadlineNotification(deadlineMs: number): Promise<string | null> {
  if (Platform.OS === 'web') return null
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: t('restTimer.notificationTitle'),
        body: t('restTimer.notificationBody'),
        sound: 'default',
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DATE,
        date: new Date(deadlineMs),
      },
    })
  } catch {
    return null
  }
}

function armDeadlineNotification(deadlineMs: number): void {
  if (Platform.OS === 'web') return
  void (async () => {
    const notificationId = await scheduleDeadlineNotification(deadlineMs)
    if (notificationId === null) return
    const current = getRestTimerState()
    if (current.status !== 'running' || current.deadlineMs !== deadlineMs) {
      void cancelScheduledDeadlineNotification(notificationId)
      return
    }
    setState({ ...current, notificationId })
  })()
}

export function startRestTimer(seconds: number): void {
  const total = clampSeconds(seconds)
  const now = Date.now()
  const deadlineMs = now + total * 1000
  cancelExistingDeadlineNotification()
  setState({
    status: 'running',
    totalSeconds: total,
    remainingMs: total * 1000,
    deadlineMs,
    pausedRemainingMs: null,
    finishedAt: null,
    notificationId: null,
  })
  armDeadlineNotification(deadlineMs)
}

export function pauseRestTimer(): void {
  if (state.status !== 'running' || state.deadlineMs === null) return
  cancelExistingDeadlineNotification()
  const remaining = Math.max(0, state.deadlineMs - Date.now())
  setState({
    ...state,
    status: 'paused',
    deadlineMs: null,
    pausedRemainingMs: remaining,
    remainingMs: remaining,
    notificationId: null,
  })
}

export function resumeRestTimer(): void {
  if (state.status !== 'paused' || state.pausedRemainingMs === null) return
  const now = Date.now()
  const deadlineMs = now + state.pausedRemainingMs
  setState({
    ...state,
    status: 'running',
    deadlineMs,
    pausedRemainingMs: null,
    remainingMs: state.pausedRemainingMs,
    notificationId: null,
  })
  armDeadlineNotification(deadlineMs)
}

export function resetRestTimer(): void {
  cancelExistingDeadlineNotification()
  setState(IDLE_STATE)
}

export function addRestSeconds(delta: number): void {
  const deltaMs = delta * 1000
  const now = Date.now()

  if (state.status === 'idle') return

  if (state.status === 'running' && state.deadlineMs !== null) {
    cancelExistingDeadlineNotification()
    const currentRemaining = Math.max(0, state.deadlineMs - now)
    const newRemaining = Math.max(0, currentRemaining + deltaMs)
    const deadlineMs = now + newRemaining
    setState({
      ...state,
      deadlineMs,
      remainingMs: newRemaining,
      totalSeconds: Math.max(0, state.totalSeconds + delta),
      notificationId: null,
    })
    if (newRemaining > 0) armDeadlineNotification(deadlineMs)
    return
  }

  if (state.status === 'paused' && state.pausedRemainingMs !== null) {
    const newRemaining = Math.max(0, state.pausedRemainingMs + deltaMs)
    setState({
      ...state,
      pausedRemainingMs: newRemaining,
      remainingMs: newRemaining,
      totalSeconds: Math.max(0, state.totalSeconds + delta),
    })
    return
  }

  if (state.status === 'finished') {
    const newRemaining = Math.max(0, deltaMs)
    if (newRemaining <= 0) return
    cancelExistingDeadlineNotification()
    const deadlineMs = now + newRemaining
    setState({
      status: 'running',
      totalSeconds: Math.ceil(newRemaining / 1000),
      remainingMs: newRemaining,
      deadlineMs,
      pausedRemainingMs: null,
      finishedAt: null,
      notificationId: null,
    })
    armDeadlineNotification(deadlineMs)
  }
}

export function setRestRemainingMs(ms: number): void {
  if (state.status !== 'running' && state.status !== 'paused') return
  setState({ ...state, remainingMs: Math.max(0, ms) })
}

export function markRestTimerFinished(): void {
  if (state.status === 'finished') return
  cancelExistingDeadlineNotification()
  setState({
    ...state,
    status: 'finished',
    remainingMs: 0,
    deadlineMs: null,
    pausedRemainingMs: null,
    finishedAt: Date.now(),
    notificationId: null,
  })
}

export function reconcileRestTimer(): void {
  const current = getRestTimerState()
  if (current.status !== 'running') return
  const remaining = computeRemainingMs(current)
  setRestRemainingMs(remaining)
  if (remaining <= 0) {
    markRestTimerFinished()
  }
}

function persistable(next: RestTimerState): Omit<RestTimerState, 'remainingMs'> {
  return {
    status: next.status,
    totalSeconds: next.totalSeconds,
    deadlineMs: next.deadlineMs,
    pausedRemainingMs: next.pausedRemainingMs,
    finishedAt: next.finishedAt,
    notificationId: next.notificationId,
  }
}

async function persistRestTimer(next: RestTimerState): Promise<void> {
  if (Platform.OS === 'web') return
  if (next.status === 'idle') {
    if (lastPersisted === null) return
    lastPersisted = null
    try {
      await SecureStore.deleteItemAsync(REST_TIMER_STORAGE_KEY)
    } catch {
      return
    }
    return
  }
  const payload = JSON.stringify(persistable(next))
  if (payload === lastPersisted) return
  if (persisting) {
    persistQueued = true
    return
  }
  persisting = true
  try {
    do {
      persistQueued = false
      await SecureStore.setItemAsync(REST_TIMER_STORAGE_KEY, JSON.stringify(persistable(state)))
      lastPersisted = JSON.stringify(persistable(state))
    } while (persistQueued)
  } catch {
    return
  } finally {
    persisting = false
  }
}

export async function restoreRestTimer(): Promise<void> {
  if (Platform.OS === 'web' || hydrated) return
  let raw: string | null = null
  try {
    raw = await SecureStore.getItemAsync(REST_TIMER_STORAGE_KEY)
  } catch {
    hydrated = true
    return
  }
  hydrated = true
  if (!raw || state.status !== 'idle') return
  let parsed: Partial<RestTimerState>
  try {
    parsed = JSON.parse(raw) as Partial<RestTimerState>
  } catch {
    await SecureStore.deleteItemAsync(REST_TIMER_STORAGE_KEY).catch(() => undefined)
    return
  }
  const now = Date.now()
  if (parsed.status === 'running' && typeof parsed.deadlineMs === 'number') {
    const remaining = Math.max(0, parsed.deadlineMs - now)
    if (remaining <= 0) {
      markRestTimerFinished()
      return
    }
    setState({
      status: 'running',
      totalSeconds: parsed.totalSeconds ?? 0,
      remainingMs: remaining,
      deadlineMs: parsed.deadlineMs,
      pausedRemainingMs: null,
      finishedAt: null,
      notificationId: typeof parsed.notificationId === 'string' ? parsed.notificationId : null,
    })
    return
  }
  if (parsed.status === 'paused' && typeof parsed.pausedRemainingMs === 'number') {
    setState({
      status: 'paused',
      totalSeconds: parsed.totalSeconds ?? 0,
      remainingMs: parsed.pausedRemainingMs,
      deadlineMs: null,
      pausedRemainingMs: parsed.pausedRemainingMs,
      finishedAt: null,
      notificationId: null,
    })
    return
  }
  if (parsed.status === 'finished') {
    setState({
      status: 'finished',
      totalSeconds: parsed.totalSeconds ?? 0,
      remainingMs: 0,
      deadlineMs: null,
      pausedRemainingMs: null,
      finishedAt: typeof parsed.finishedAt === 'number' ? parsed.finishedAt : now,
      notificationId: null,
    })
  }
}
