import { apiOrigin } from '@/api/env'
import { getAccessToken } from '@/domains/auth'
import { getSelectedAthlete } from '@/domains/entry'

export type ExportFormat = 'xlsx' | 'markdown' | 'pdf'
export type ExportKind = 'program' | 'block' | 'lifetime'

export interface ExportWindow {
  key: string
  start: string
  end: string
  weekStart: number
  weekEnd: number
}

export interface ExportOptions {
  kind: ExportKind
  format: ExportFormat
  athletePk?: string | null
  blockKey?: string
  window?: ExportWindow | null
}

export interface ExportResult {
  filename: string
  contentType: string
  size: number
  fileUri: string
}

const FORMATS: Record<ExportFormat, { path: string; contentType: string; filename: string }> = {
  xlsx: {
    path: 'xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: 'program_history.xlsx',
  },
  markdown: {
    path: 'markdown',
    contentType: 'text/markdown; charset=utf-8',
    filename: 'program_history.md',
  },
  pdf: {
    path: 'pdf',
    contentType: 'application/pdf',
    filename: 'program_history.pdf',
  },
}

const BLOCKED_PREFIXES = ['text/html', 'application/xhtml+xml']

export class ExportExpiredSessionError extends Error {
  constructor() {
    super('Sign-in expired. Sign in again to download exports.')
    this.name = 'ExportExpiredSessionError'
  }
}

export function isExpiredSessionError(error: unknown): boolean {
  return error instanceof ExportExpiredSessionError
}

function exportPath(options: ExportOptions): string {
  const format = FORMATS[options.format]
  if (options.kind === 'block') {
    const block = options.blockKey
    if (!block) throw new Error('Block export requires a block key')
    return `/api/analytics/blocks/${encodeURIComponent(block)}/export/${format.path}`
  }
  if (options.kind === 'lifetime') return `/api/analytics/lifetime/export/${format.path}`
  const params = new URLSearchParams({ block: 'current' })
  const window = options.window
  if (window) {
    params.set('window_key', window.key)
    params.set('window_start', window.start)
    params.set('window_end', window.end)
    params.set('week_start', String(window.weekStart))
    params.set('week_end', String(window.weekEnd))
  }
  return `/api/export/${format.path}?${params.toString()}`
}

function requestHeaders(athletePk: string | null | undefined): Record<string, string> {
  const headers: Record<string, string> = {}
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const athlete = athletePk ?? getSelectedAthlete()
  if (athlete) headers['X-Selected-Athlete-Pk'] = athlete
  return headers
}

function exportFilename(header: string | null, format: ExportFormat): string {
  if (header) {
    const quoted = /filename="([^"]+)"/.exec(header)
    if (quoted?.[1]) return quoted[1]
    const plain = /filename=([^;]+)/.exec(header)
    if (plain?.[1]) return plain[1].trim()
  }
  return FORMATS[format].filename
}

function looksLikeHtml(body: Uint8Array): boolean {
  const head = new TextDecoder().decode(body.slice(0, 512)).trimStart().toLowerCase()
  return head.startsWith('<!doctype html') || head.startsWith('<html')
}

export async function downloadExport(options: ExportOptions): Promise<ExportResult> {
  const format = FORMATS[options.format]
  const response = await fetch(`${apiOrigin}${exportPath(options)}`, {
    headers: requestHeaders(options.athletePk),
  })
  if (response.status === 401 || response.status === 403) throw new ExportExpiredSessionError()
  if (!response.ok) {
    let message = `Export failed (${response.status})`
    try {
      const payload = (await response.json()) as { error?: string }
      if (payload.error) message = payload.error
    } catch {
      message = response.statusText || message
    }
    throw new Error(message)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (BLOCKED_PREFIXES.some(prefix => contentType.toLowerCase().startsWith(prefix))) {
    throw new ExportExpiredSessionError()
  }
  const body = new Uint8Array(await response.arrayBuffer())
  if (body.length === 0) throw new ExportExpiredSessionError()
  if (looksLikeHtml(body)) throw new ExportExpiredSessionError()
  const { File, Paths } = await import('expo-file-system')
  const filename = exportFilename(response.headers.get('content-disposition'), options.format)
  const target = new File(Paths.cache, `${Date.now()}-${filename.replace(/[^A-Za-z0-9._-]/g, '_')}`)
  if (target.exists) target.delete()
  target.create()
  await target.write(body)
  return {
    filename,
    contentType: contentType || format.contentType,
    size: body.length,
    fileUri: target.uri,
  }
}
