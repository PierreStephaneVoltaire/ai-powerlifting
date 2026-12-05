import axios, { CanceledError } from 'axios'
import { requestAthlete, requestPartition } from './context'
import {
  acquireMutation,
  isNonRetryableMutationStatus,
  isQueueableMutation,
  markMutationBlocked,
  markMutationFailure,
  releaseMutationLease,
  removeMutation,
} from './drafts'

declare module 'axios' {
  interface AxiosRequestConfig {
    powerliftingReplay?: boolean
    powerliftingPartition?: string
    powerliftingViewAthlete?: string
  }
  interface InternalAxiosRequestConfig {
    powerliftingViewAthlete?: string
    powerliftingPartition?: string
    powerliftingMutationId?: string
    powerliftingLeaseToken?: string
    powerliftingReplay?: boolean
  }
}

export class OfflineQueuedError extends Error {
  readonly mutationId: string
  constructor(mutationId: string) {
    super('Saved locally; it will synchronize after reauthorization')
    this.name = 'OfflineQueuedError'
    this.mutationId = mutationId
  }
}

function isOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return true
  return navigator.onLine
}

function dispatchAccessChanged(): void {
  if (typeof window !== 'undefined' && typeof Event !== 'undefined') {
    window.dispatchEvent(new Event('powerlifting-access-changed'))
  }
}

const api = axios.create({
  baseURL: import.meta.env?.VITE_API_BASE_URL || '/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use(async config => {
  const partition = config.powerliftingPartition || requestPartition()
  if (partition !== requestPartition()) throw new CanceledError('The Person or Athlete context changed')
  config.powerliftingPartition = partition
  const method = (config.method || 'get').toUpperCase()
  if (config.powerliftingViewAthlete) {
    if (method !== 'GET') throw new CanceledError('Viewing another Athlete is read-only')
    config.headers.set('X-Selected-Athlete-Pk', config.powerliftingViewAthlete)
    return config
  }
  config.headers.set('X-Selected-Athlete-Pk', requestAthlete())
  if (config.powerliftingReplay) return config
  const url = config.url || ''
  if (!isQueueableMutation(method, url, config.data)) return config
  const body = config.data as Record<string, unknown>
  const online = isOnline()
  const { mutation, leaseToken } = await acquireMutation({ method, url, data: body }, partition, { claim: online })
  if (partition !== requestPartition()) {
    if (leaseToken) await releaseMutationLease(mutation.id, leaseToken).catch(() => {})
    throw new CanceledError('The change remains saved for the original Person and Athlete')
  }
  config.powerliftingMutationId = mutation.id
  config.powerliftingLeaseToken = leaseToken
  if (mutation.status === 'blocked') throw new CanceledError('This change needs access reauthorization before retrying')
  if (!online) throw new OfflineQueuedError(mutation.id)
  return config
})

api.interceptors.response.use(async response => {
  const mutationId = response.config.powerliftingMutationId
  if (mutationId) await removeMutation(mutationId).catch(() => {})
  if (response.config.powerliftingPartition !== requestPartition()) throw new CanceledError('The Person or Athlete context changed')
  return response
}, async error => {
  const method = (error.config?.method || 'GET').toUpperCase()
  const url = error.config?.url || ''
  const status = error.response?.status
  const responseData = error.response?.data
  console.error(`[API ${method} ${url}]`, {
    status,
    error: responseData?.error ?? error.message,
    code: responseData?.code ?? error.code,
    details: responseData?.details,
    response: responseData,
  }, error)
  const mutationId = error.config?.powerliftingMutationId
  const leaseToken = error.config?.powerliftingLeaseToken
  if (mutationId) {
    if (isNonRetryableMutationStatus(status)) {
      await removeMutation(mutationId).catch(() => {})
    } else if (status === 401 || status === 403) {
      await markMutationBlocked(mutationId, leaseToken).catch(() => {})
    } else if (leaseToken) {
      await markMutationFailure(
        mutationId,
        error instanceof Error ? error.message : 'Could not synchronize this change',
        leaseToken,
      ).catch(() => {})
    }
  }
  if (!error.config?.powerliftingViewAthlete && error.config?.powerliftingPartition === requestPartition() && [401, 403].includes(status)) {
    dispatchAccessChanged()
  }
  return Promise.reject(error)
})

export default api
