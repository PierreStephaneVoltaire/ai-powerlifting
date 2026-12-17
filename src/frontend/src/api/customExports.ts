import api from './http'
import type {
  CustomExportDefinition,
  CustomExportDestination,
  CustomExportFieldOption,
  CustomExportPreview,
  CustomExportPreviewSheet,
  CustomExportSpec,
  CustomExportVerdict,
  GoogleDriveConnection,
  GooglePickerToken,
} from '@powerlifting/types'

interface RunExportPayload {
  id?: string
  spec?: CustomExportSpec
  destination?: CustomExportDestination | null
}

function unwrap<T>(payload: unknown): T {
  if (payload && typeof payload === 'object' && 'data' in payload && (payload as Record<string, unknown>).data !== undefined) {
    return (payload as { data: T }).data
  }
  return payload as T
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

export async function getCustomExportFields(): Promise<CustomExportFieldOption[]> {
  const res = await api.get('/custom-exports/fields')
  const body = unwrap<{ fields?: CustomExportFieldOption[] | Record<string, string[]> }>(res.data)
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

export async function listCustomExports(): Promise<CustomExportDefinition[]> {
  const res = await api.get('/custom-exports')
  const body = unwrap<{ items?: CustomExportDefinition[]; exports?: CustomExportDefinition[] }>(res.data)
  return (body.items ?? body.exports ?? []).map(normalizeRecord)
}

export async function getCustomExport(id: string): Promise<CustomExportDefinition> {
  const res = await api.get(`/custom-exports/${encodeURIComponent(id)}`)
  const body = unwrap<{ definition?: CustomExportDefinition; export?: CustomExportDefinition } & CustomExportDefinition>(res.data)
  return normalizeRecord(body.definition ?? body.export ?? body)
}

export async function validateCustomExportTemplate(payload: FormData): Promise<CustomExportVerdict> {
  const res = await api.post('/custom-exports/validate', payload)
  const body = unwrap<{ verdict?: CustomExportVerdict } & CustomExportVerdict>(res.data)
  return body.verdict ?? body
}

export async function saveCustomExport(payload: {
  id?: string
  name: string
  spec: CustomExportSpec
  destination?: CustomExportDestination | null
}): Promise<CustomExportDefinition> {
  const res = await api.post('/custom-exports', {
    export_id: payload.id,
    name: payload.name,
    spec: payload.spec,
    destination: payload.destination,
  })
  return normalizeRecord(unwrap<CustomExportDefinition>(res.data))
}

export async function updateCustomExport(id: string, payload: {
  name?: string
  spec?: CustomExportSpec
  destination?: CustomExportDestination | null
}): Promise<CustomExportDefinition> {
  const res = await api.put(`/custom-exports/${encodeURIComponent(id)}`, payload)
  return unwrap<CustomExportDefinition>(res.data)
}

export async function deleteCustomExport(id: string): Promise<void> {
  await api.delete(`/custom-exports/${encodeURIComponent(id)}`)
}

export async function previewCustomExport(payload: { spec: CustomExportSpec; destination?: CustomExportDestination | null }): Promise<CustomExportPreview> {
  const res = await api.post('/custom-exports/preview', payload)
  const body = unwrap<{
    sheets?: CustomExportPreviewSheet[] | Record<string, string[][]>
    warnings?: string[]
    truncated?: boolean
  }>(res.data)
  let sheets: CustomExportPreviewSheet[] = []
  if (Array.isArray(body.sheets)) {
    sheets = body.sheets
  } else if (body.sheets && typeof body.sheets === 'object') {
    sheets = Object.entries(body.sheets).map(([name, rows]) => {
      const list = Array.isArray(rows) ? rows : []
      return {
        name,
        headers: list.length > 0 ? [list[0]] : [],
        rows: list.length > 1 ? list.slice(1) : list,
        formula_cells: [],
      }
    })
  }
  return {
    sheets,
    warnings: body.warnings ?? [],
    truncated: Boolean(body.truncated),
  }
}

export async function runCustomExportDownload(payload: RunExportPayload): Promise<void> {
  const targetId = encodeURIComponent(payload.id || 'draft')
  const res = await api.post(`/custom-exports/${targetId}/run`, {
    mode: 'download',
    spec: payload.spec,
    destination: payload.destination,
  }, { responseType: 'blob' })
  const disposition = res.headers['content-disposition']
  const match = typeof disposition === 'string' ? disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/i) : null
  const filename = match ? match[1].replace(/['"]/g, '') : 'custom-export.xlsx'
  const blob = res.data as Blob
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export async function runCustomExportSync(payload: RunExportPayload): Promise<{
  sheets: number
  rows: number
  spreadsheetUrl: string | null
  videosUploaded: number
}> {
  const targetId = encodeURIComponent(payload.id || 'draft')
  const res = await api.post(`/custom-exports/${targetId}/run`, {
    mode: 'google_sheets',
    spec: payload.spec,
    destination: payload.destination,
  })
  const body = unwrap<{
    sheets_added?: string[]
    weeks_synced?: string[]
    requests_sent?: number
    spreadsheet?: { spreadsheet_url?: string | null; url?: string | null }
    spreadsheet_url?: string | null
    url?: string | null
    videos_uploaded?: number
  }>(res.data)
  return {
    sheets: (body.weeks_synced?.length ?? 0) + (body.sheets_added?.length ?? 0),
    rows: body.requests_sent ?? 0,
    spreadsheetUrl: body.spreadsheet?.spreadsheet_url ?? body.spreadsheet?.url ?? body.spreadsheet_url ?? body.url ?? null,
    videosUploaded: body.videos_uploaded ?? 0,
  }
}

export async function getGDriveStatus(): Promise<GoogleDriveConnection> {
  const res = await api.get('/custom-exports/integrations/google-drive/status')
  return unwrap<GoogleDriveConnection>(res.data)
}

export async function connectGDrive(): Promise<{ authUrl: string }> {
  const res = await api.post('/custom-exports/integrations/google-drive/connect')
  const body = unwrap<{ auth_url: string }>(res.data)
  return { authUrl: body.auth_url }
}

export async function getGDrivePickerToken(): Promise<GooglePickerToken> {
  const res = await api.post('/custom-exports/integrations/google-drive/picker-token')
  return unwrap<GooglePickerToken>(res.data)
}

export async function createGDriveSheet(payload: { title: string }): Promise<{
  spreadsheetId: string
  spreadsheetUrl: string
}> {
  const res = await api.post('/custom-exports/integrations/google-drive/create-sheet', payload)
  const body = unwrap<{
    spreadsheet?: { spreadsheet_id?: string; id?: string; spreadsheet_url?: string; url?: string }
    spreadsheet_id?: string
    id?: string
    spreadsheet_url?: string
    url?: string
  }>(res.data)
  const spreadsheet = body.spreadsheet ?? {}
  return {
    spreadsheetId: spreadsheet.spreadsheet_id ?? spreadsheet.id ?? body.spreadsheet_id ?? body.id ?? '',
    spreadsheetUrl: spreadsheet.spreadsheet_url ?? spreadsheet.url ?? body.spreadsheet_url ?? body.url ?? '',
  }
}

export async function disconnectGDrive(): Promise<void> {
  await api.delete('/custom-exports/integrations/google-drive')
}
