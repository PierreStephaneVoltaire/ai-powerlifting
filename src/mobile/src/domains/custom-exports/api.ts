import * as Sharing from 'expo-sharing'
import type {
  CustomExportDefinition,
  CustomExportDestination,
  CustomExportFieldOption,
  CustomExportPreview,
  CustomExportPreviewSheet,
  CustomExportSpec,
  GoogleDriveConnection,
} from '@powerlifting/types'
import { apiOrigin } from '@/api/env'
import { apiRequest } from '@/api/http'
import { getAccessToken } from '@/domains/auth'
import { getSelectedAthlete } from '@/domains/entry'

const BASE = '/api/custom-exports'

export interface RunCustomExportPayload {
  id?: string
  spec?: CustomExportSpec
  destination?: CustomExportDestination | null
}

export interface CustomExportDownloadResult {
  status: 'shared' | 'saved'
  filename: string
  fileUri: string
}

export interface CustomExportSyncResult {
  sheets: number
  rows: number
  spreadsheetUrl: string | null
  videosUploaded: number
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const athlete = getSelectedAthlete()
  if (athlete) headers['X-Selected-Athlete-Pk'] = athlete
  return headers
}

function runTarget(payload: RunCustomExportPayload): string {
  return `${BASE}/${encodeURIComponent(payload.id || 'draft')}/run`
}

function normalizePreviewSheets(
  sheets: CustomExportPreviewSheet[] | Record<string, string[][]> | undefined,
): CustomExportPreviewSheet[] {
  if (Array.isArray(sheets)) return sheets
  if (!sheets || typeof sheets !== 'object') return []
  return Object.entries(sheets).map(([name, rows]) => {
    const list = Array.isArray(rows) ? rows : []
    return {
      name,
      headers: list.length > 0 ? [list[0]] : [],
      rows: list.length > 1 ? list.slice(1) : list,
      formula_cells: [],
    }
  })
}

function dispositionFilename(header: string | null): string {
  if (header) {
    const quoted = /filename="([^"]+)"/.exec(header)
    if (quoted?.[1]) return quoted[1]
    const plain = /filename=([^;]+)/.exec(header)
    if (plain?.[1]) return plain[1].trim()
  }
  return 'custom-export.xlsx'
}

function humanLabel(field: string): string {
  return field
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function inferType(field: string): CustomExportFieldOption['type'] {
  const lower = field.toLowerCase()
  if (/date|_at$|_on|_time/.test(lower)) return 'date'
  if (/^is_|^has_|^can_|_flag|_bool/.test(lower)) return 'boolean'
  if (/weight|reps|kg|lb|max|total|load|rpe|rir|duration/.test(lower)) return 'number'
  return 'string'
}

function normalizeRecord(record: unknown): CustomExportDefinition {
  const raw = record as Record<string, unknown>
  const sk = String(raw.sk ?? raw.export_id ?? '')
  const export_id = String(raw.export_id ?? raw.sk ?? '')
  return { ...(raw as unknown as CustomExportDefinition), sk, export_id }
}

export async function listCustomExports(): Promise<CustomExportDefinition[]> {
  const body = await apiRequest<{ items?: CustomExportDefinition[]; exports?: CustomExportDefinition[] }>(BASE, {
    headers: authHeaders(),
  })
  return (body.items ?? body.exports ?? []).map(normalizeRecord)
}

export async function getCustomExportFields(): Promise<CustomExportFieldOption[]> {
  const body = await apiRequest<{ fields?: CustomExportFieldOption[] | Record<string, string[]> }>(`${BASE}/fields`, {
    headers: authHeaders(),
  })
  const raw = body.fields ?? body
  if (Array.isArray(raw)) {
    return raw.map((item) => {
      if (typeof item === 'string') {
        return { dataset: 'sessions', field: item, label: humanLabel(item), type: inferType(item) }
      }
      return {
        dataset: item.dataset ?? 'sessions',
        field: item.field,
        label: item.label ?? humanLabel(item.field),
        type: item.type ?? inferType(item.field),
      }
    })
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, string[]>).flatMap(([dataset, fields]) =>
      (fields ?? []).map((field) => ({
        dataset: dataset as CustomExportFieldOption['dataset'],
        field,
        label: humanLabel(field),
        type: inferType(field),
      })),
    )
  }
  return []
}

export async function saveCustomExport(payload: {
  id?: string
  name: string
  spec: CustomExportSpec
  destination?: CustomExportDestination | null
}): Promise<CustomExportDefinition> {
  return normalizeRecord(
    await apiRequest<CustomExportDefinition>(BASE, {
      method: 'POST',
      headers: authHeaders(),
      body: {
        export_id: payload.id,
        name: payload.name,
        spec: payload.spec,
        destination: payload.destination ?? null,
      },
    }),
  )
}

export async function deleteCustomExport(id: string): Promise<void> {
  await apiRequest<unknown>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() })
}

export async function previewCustomExport(payload: { spec: CustomExportSpec; destination?: CustomExportDestination | null }): Promise<CustomExportPreview> {
  const body = await apiRequest<{
    sheets?: CustomExportPreviewSheet[] | Record<string, string[][]>
    warnings?: string[]
    truncated?: boolean
  }>(`${BASE}/preview`, { method: 'POST', headers: authHeaders(), body: payload })
  return {
    sheets: normalizePreviewSheets(body.sheets),
    warnings: body.warnings ?? [],
    truncated: Boolean(body.truncated),
  }
}

export async function runCustomExportSync(payload: RunCustomExportPayload): Promise<CustomExportSyncResult> {
  const body = await apiRequest<{
    sheets_added?: string[]
    weeks_synced?: string[]
    requests_sent?: number
    spreadsheet?: { spreadsheet_url?: string | null; url?: string | null }
    spreadsheet_url?: string | null
    url?: string | null
    videos_uploaded?: number
  }>(runTarget(payload), {
    method: 'POST',
    headers: authHeaders(),
    body: { mode: 'google_sheets', spec: payload.spec, destination: payload.destination },
  })
  return {
    sheets: (body.weeks_synced?.length ?? 0) + (body.sheets_added?.length ?? 0),
    rows: body.requests_sent ?? 0,
    spreadsheetUrl: body.spreadsheet?.spreadsheet_url ?? body.spreadsheet?.url ?? body.spreadsheet_url ?? body.url ?? null,
    videosUploaded: body.videos_uploaded ?? 0,
  }
}

export async function runCustomExportDownload(payload: RunCustomExportPayload): Promise<CustomExportDownloadResult> {
  const response = await fetch(`${apiOrigin}${runTarget(payload)}`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'download', spec: payload.spec, destination: payload.destination }),
  })
  if (!response.ok) {
    let message = `Export failed (${response.status})`
    try {
      const body = (await response.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      message = response.statusText || message
    }
    throw new Error(message)
  }
  const contentType = response.headers.get('content-type') ?? ''
  const body = new Uint8Array(await response.arrayBuffer())
  const { File, Paths } = await import('expo-file-system')
  const filename = dispositionFilename(response.headers.get('content-disposition'))
  const target = new File(Paths.cache, `${Date.now()}-${filename.replace(/[^A-Za-z0-9._-]/g, '_')}`)
  if (target.exists) target.delete()
  target.create()
  await target.write(body)
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target.uri, { dialogTitle: filename, mimeType: contentType || 'application/octet-stream' })
    return { status: 'shared', filename, fileUri: target.uri }
  }
  return { status: 'saved', filename, fileUri: target.uri }
}

export async function getGDriveStatus(): Promise<GoogleDriveConnection> {
  return apiRequest<GoogleDriveConnection>(`${BASE}/integrations/google-drive/status`, { headers: authHeaders() })
}

export async function connectGDrive(): Promise<{ authUrl: string }> {
  const body = await apiRequest<{ auth_url: string }>(`${BASE}/integrations/google-drive/connect`, {
    method: 'POST',
    headers: authHeaders(),
  })
  return { authUrl: body.auth_url }
}

export async function createGDriveSheet(payload: { title: string }): Promise<{
  spreadsheetId: string
  spreadsheetUrl: string
}> {
  const body = await apiRequest<{
    spreadsheet?: { spreadsheet_id?: string; id?: string; spreadsheet_url?: string; url?: string }
    spreadsheet_id?: string
    id?: string
    spreadsheet_url?: string
    url?: string
  }>(`${BASE}/integrations/google-drive/create-sheet`, { method: 'POST', headers: authHeaders(), body: payload })
  const spreadsheet = body.spreadsheet ?? {}
  return {
    spreadsheetId: spreadsheet.spreadsheet_id ?? spreadsheet.id ?? body.spreadsheet_id ?? body.id ?? '',
    spreadsheetUrl: spreadsheet.spreadsheet_url ?? spreadsheet.url ?? body.spreadsheet_url ?? body.url ?? '',
  }
}

export async function disconnectGDrive(): Promise<void> {
  await apiRequest<unknown>(`${BASE}/integrations/google-drive`, { method: 'DELETE', headers: authHeaders() })
}