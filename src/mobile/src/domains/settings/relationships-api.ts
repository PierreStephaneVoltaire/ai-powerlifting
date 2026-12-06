import * as Crypto from 'expo-crypto'
import { nativeFetch } from '@/domains/auth'
import type { RelationshipRequest, RelationshipsResponse } from '@/domains/entry'

export type { RelationshipRequest, RelationshipsResponse }
export type RelationshipScope = 'read' | 'write'

export interface RelationshipNotification {
  notification_id: string
  kind: string
  payload: Record<string, unknown>
  read_at: string | null
  created_at: string
}

export interface NotificationListResult {
  notifications: RelationshipNotification[]
  total: number
}

export interface RelationshipFavorite {
  athlete_mapped_pk: string
}

function idempotencyKey(): string {
  return Crypto.randomUUID()
}

export async function listRelationshipsApi(): Promise<RelationshipsResponse> {
  return nativeFetch<RelationshipsResponse>('/grants/requests')
}

export async function createRelationshipRequestApi(payload: {
  athlete_mapped_pk: string
  recipient_person_pk: string
  relationship_type: 'coach' | 'handler' | 'peer'
  scope: RelationshipScope
  tied_competition_ids: string[]
  replace_current_relationship_id?: string
  note?: string
}): Promise<RelationshipRequest> {
  return nativeFetch<RelationshipRequest>('/grants/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, idempotency_key: idempotencyKey() }),
  })
}

export async function respondRelationshipApi(
  relationshipId: string,
  action: 'approve' | 'reject',
  authorization: {
    scope?: RelationshipScope
    permissions?: string[]
    tied_competition_ids?: string[]
    replace_current_relationship_id?: string
  } = {},
): Promise<RelationshipRequest> {
  return nativeFetch<RelationshipRequest>('/grants/requests/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ relationship_id: relationshipId, action, ...authorization, idempotency_key: idempotencyKey() }),
  })
}

export async function revokeRelationshipApi(relationshipId: string): Promise<RelationshipRequest> {
  return nativeFetch<RelationshipRequest>('/grants/requests/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ relationship_id: relationshipId, idempotency_key: idempotencyKey() }),
  })
}

export async function cancelRelationshipApi(relationshipId: string): Promise<RelationshipRequest> {
  return nativeFetch<RelationshipRequest>('/grants/requests/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ relationship_id: relationshipId, action: 'cancel', idempotency_key: idempotencyKey() }),
  })
}

export async function listFavoritesApi(): Promise<{ favorites: RelationshipFavorite[] }> {
  return nativeFetch<{ favorites: RelationshipFavorite[] }>('/grants/favorites')
}

export async function setFavoriteApi(athleteMappedPk: string, action: 'add' | 'remove'): Promise<unknown> {
  return nativeFetch<unknown>('/grants/favorites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ athlete_mapped_pk: athleteMappedPk, action }),
  })
}

export async function listNotificationsApi(): Promise<NotificationListResult> {
  return nativeFetch<NotificationListResult>('/grants/notifications')
}

export async function markNotificationsReadApi(notificationIds: string[]): Promise<{ marked: number }> {
  const batches: string[][] = []
  for (let index = 0; index < notificationIds.length; index += 100) {
    batches.push(notificationIds.slice(index, index + 100))
  }
  const responses = await Promise.all(
    batches.map(batch =>
      nativeFetch<{ marked: number }>('/grants/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notification_ids: batch }),
      }),
    ),
  )
  return { marked: responses.reduce((total, response) => total + response.marked, 0) }
}
