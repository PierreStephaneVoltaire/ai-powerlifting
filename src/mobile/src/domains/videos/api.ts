import type { SessionVideo, VideoLibraryResponse, VideoSort } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export interface VideoLibraryQuery {
  exercise?: string
  sort?: VideoSort
}

export async function getVideos(query: VideoLibraryQuery = {}): Promise<VideoLibraryResponse> {
  const params = new URLSearchParams()
  if (query.exercise) params.set('exercise', query.exercise)
  params.set('sort', query.sort ?? 'newest')
  return nativeFetch<VideoLibraryResponse>(`/videos?${params.toString()}`)
}

export interface UpdateSessionVideoInput {
  exerciseName?: string
  setNumber?: number
  notes?: string
}

export async function updateSessionVideo(
  sessionDate: string,
  videoId: string,
  updates: UpdateSessionVideoInput,
  sessionId?: string,
): Promise<SessionVideo> {
  return nativeFetch<SessionVideo>(`/videos/current/${encodeURIComponent(sessionDate)}/${encodeURIComponent(videoId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...updates, ...(sessionId ? { sessionId } : {}) }),
  })
}

export async function removeSessionVideo(sessionDate: string, videoId: string, sessionId?: string): Promise<void> {
  await nativeFetch<unknown>(`/videos/current/${encodeURIComponent(sessionDate)}/${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: sessionId ? JSON.stringify({ sessionId }) : undefined,
  })
}

export interface ResolvedMediaUrl {
  url: string
  expiresAt: number | null
  cacheSeconds: number
}

export async function resolveSessionMediaUrl(s3Key: string): Promise<ResolvedMediaUrl> {
  const encoded = s3Key
    .split('/')
    .map(encodeURIComponent)
    .join('/')
  return nativeFetch<ResolvedMediaUrl>(`/videos/media-url/${encoded}`)
}
