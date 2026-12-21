import * as Crypto from 'expo-crypto'
import * as SQLite from 'expo-sqlite'
import { ApiError } from '@/api/http'
import { isNonRetryableMutationStatus, isQueueableMutation, mutationFingerprint } from './offline-rules'
import {
  canonicalSnapshot,
  createOfflineEngine,
  DEFAULT_MUTATION_LEASE_MS,
  draftBindingFromDraft,
  fallbackSessionDraftBinding,
  isSameSessionMutation,
  partitionKey,
  sessionDraftKey,
  type AcquireMutationResult,
  type Draft,
  type DraftBinding,
  type MutationInput,
  type MutationSender,
  type MutationSettleContext,
  type MutationStatus,
  type MutationSyncOptions,
  type PendingMutation,
} from './offline-engine'

export {
  canonicalSnapshot,
  DEFAULT_MUTATION_LEASE_MS,
  draftBindingFromDraft,
  fallbackSessionDraftBinding,
  isNonRetryableMutationStatus,
  isQueueableMutation,
  isSameSessionMutation,
  mutationFingerprint,
  partitionKey,
  sessionDraftKey,
}

export type {
  AcquireMutationResult,
  Draft,
  DraftBinding,
  MutationInput,
  MutationSender,
  MutationSettleContext,
  MutationStatus,
  MutationSyncOptions,
  PendingMutation,
}

const DATABASE_NAME = 'nolift-offline'

const engine = createOfflineEngine({
  openDatabase: () => SQLite.openDatabaseAsync(DATABASE_NAME),
  randomUUID: () => Crypto.randomUUID(),
  getErrorStatus: (cause) => (cause instanceof ApiError ? cause.status : undefined),
})

export const saveDraft = engine.saveDraft
export const readDraft = engine.readDraft
export const removeDraft = engine.removeDraft
export const removeDraftIfValue = engine.removeDraftIfValue
export const removeDraftIfBinding = engine.removeDraftIfBinding
export const acquireMutation = engine.acquireMutation
export const claimMutation = engine.claimMutation
export const releaseMutationLease = engine.releaseMutationLease
export const removeMutation = engine.removeMutation
export const completeMutation = engine.completeMutation
export const markMutationFailure = engine.markMutationFailure
export const markMutationBlocked = engine.markMutationBlocked
export const listMutations = engine.listMutations
export const resumeMutations = engine.resumeMutations
export const synchronizePendingMutations = engine.synchronizePendingMutations
