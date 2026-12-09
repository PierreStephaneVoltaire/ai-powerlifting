import type { SessionVideo, VideoLibraryItem, VideoLibraryResponse } from '@powerlifting/types'
import { getAccessToken, nativeApiUrl, nativeFetch } from '@/domains/auth'
import { ApiError } from '@/api/http'
import { getSelectedAthlete } from '@/domains/entry/selection'

export const VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-msvideo'] as const
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024
export const VIDEO_PART_BYTES = 90 * 1024 * 1024
const PART_ATTEMPTS = 3

export interface VideoUploadSession {
  videoId: string
  s3Key: string
  uploadId: string
  partSize: number
  partCount: number
}

export interface UploadedPart {
  partNumber: number
  etag: string
}

export interface StartUploadInput {
  filename: string
  mimeType: string
  size: number
  sessionId?: string
}

export interface CompleteUploadInput {
  uploadId: string
  s3Key: string
  parts: UploadedPart[]
  exerciseName?: string
  setNumber?: number
  notes?: string
  sessionId?: string
}

export interface UploadVideoOptions {
  sessionDate: string
  fileUri: string
  filename: string
  mimeType: string
  size: number
  exerciseName?: string
  setNumber?: number
  notes?: string
  sessionId?: string
  onProgress?: (percent: number) => void
}

export function isValidVideoType(mimeType: string | null | undefined): boolean {
  return typeof mimeType === 'string' && (VIDEO_MIME_TYPES as readonly string[]).includes(mimeType)
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export async function listVideos(sessionDate: string, sessionId?: string): Promise<VideoLibraryItem[]> {
  const result = await nativeFetch<VideoLibraryResponse>('/videos')
  const items = result?.videos ?? []
  return items.filter(item => item.session_date === sessionDate && (!sessionId || item.session_id === sessionId))
}

export async function startUpload(sessionDate: string, input: StartUploadInput): Promise<VideoUploadSession> {
  return nativeFetch<VideoUploadSession>(`/videos/current/${encodeURIComponent(sessionDate)}/uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: input.filename,
      mimeType: input.mimeType,
      size: input.size,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    }),
  })
}

function uploadHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' }
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const athlete = getSelectedAthlete()
  if (athlete) headers['X-Selected-Athlete-Pk'] = athlete
  return headers
}

export async function uploadPart(url: string, body: ArrayBuffer, signal?: AbortSignal): Promise<UploadedPart> {
  const response = await fetch(url, { method: 'PUT', headers: uploadHeaders(), body, signal })
  if (!response.ok) {
    let message = `Video part upload failed (${response.status})`
    try {
      const payload = (await response.json()) as { error?: string }
      if (payload.error) message = payload.error
    } catch {
      message = response.statusText || message
    }
    throw new ApiError(response.status, `http_${response.status}`, message)
  }
  const payload = (await response.json()) as { data?: UploadedPart }
  const part = payload.data
  if (!part?.etag) throw new ApiError(response.status, 'invalid_part_response', 'Video part upload response is missing its etag')
  return part
}

async function uploadPartWithRetry(url: string, body: ArrayBuffer, signal?: AbortSignal): Promise<UploadedPart> {
  let lastError: unknown
  for (let attempt = 1; attempt <= PART_ATTEMPTS; attempt += 1) {
    try {
      return await uploadPart(url, body, signal)
    } catch (error) {
      lastError = error
      if (signal?.aborted) throw error
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Video part upload failed')
}

export async function completeUpload(sessionDate: string, videoId: string, input: CompleteUploadInput): Promise<SessionVideo> {
  return nativeFetch<SessionVideo>(`/videos/current/${encodeURIComponent(sessionDate)}/uploads/${encodeURIComponent(videoId)}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      uploadId: input.uploadId,
      s3Key: input.s3Key,
      parts: input.parts,
      ...(input.exerciseName ? { exerciseName: input.exerciseName } : {}),
      ...(input.setNumber !== undefined ? { setNumber: input.setNumber } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    }),
  })
}

export async function abortUpload(sessionDate: string, videoId: string, uploadId: string, s3Key: string): Promise<void> {
  const query = new URLSearchParams({ uploadId, s3Key })
  await nativeFetch<unknown>(`/videos/current/${encodeURIComponent(sessionDate)}/uploads/${encodeURIComponent(videoId)}?${query.toString()}`, {
    method: 'DELETE',
  })
}

export async function deleteVideo(sessionDate: string, videoId: string, sessionId?: string): Promise<void> {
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

async function readRange(fileUri: string, start: number, length: number): Promise<ArrayBuffer> {
  const { File, FileMode } = await import('expo-file-system')
  const file = new File(fileUri)
  const handle = file.open(FileMode.ReadOnly)
  try {
    handle.offset = start
    const bytes = await handle.readBytes(length)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer
  } finally {
    handle.close()
  }
}

export async function uploadVideo(options: UploadVideoOptions): Promise<SessionVideo> {
  const { sessionDate, fileUri, filename, mimeType, size, exerciseName, setNumber, notes, sessionId, onProgress } = options
  if (!isValidVideoType(mimeType)) throw new ApiError(400, 'unsupported_video_type', 'Unsupported video type')
  if (!Number.isInteger(size) || size <= 0 || size > MAX_VIDEO_BYTES) {
    throw new ApiError(413, 'video_too_large', 'Video size must be between 1 byte and 500 MB')
  }
  const session = await startUpload(sessionDate, { filename, mimeType, size, sessionId })
  const ref = new URLSearchParams({ uploadId: session.uploadId, s3Key: session.s3Key })
  const videoBase = `/videos/current/${encodeURIComponent(sessionDate)}/uploads/${encodeURIComponent(session.videoId)}`
  const partCount = Math.max(1, session.partCount)
  const loaded = new Array<number>(partCount).fill(0)
  const parts: UploadedPart[] = []
  try {
    for (let index = 0; index < partCount; index += 1) {
      const start = index * session.partSize
      const length = Math.min(session.partSize, size - start)
      const chunk = await readRange(fileUri, start, length)
      const url = nativeApiUrl(`${videoBase}/parts/${index + 1}?${ref.toString()}`)
      const uploaded = await uploadPartWithRetry(url, chunk)
      loaded[index] = length
      const total = loaded.reduce((sum, value) => sum + value, 0)
      onProgress?.(Math.min(99, Math.round((total / size) * 100)))
      parts.push(uploaded)
    }
  } catch (error) {
    await abortUpload(sessionDate, session.videoId, session.uploadId, session.s3Key).catch(() => undefined)
    throw error
  }
  const video = await completeUpload(sessionDate, session.videoId, {
    uploadId: session.uploadId,
    s3Key: session.s3Key,
    parts,
    exerciseName,
    setNumber,
    notes,
    sessionId,
  })
  if (!video.video_id) throw new ApiError(500, 'invalid_video_response', 'Video upload response is invalid')
  onProgress?.(100)
  return video
}
