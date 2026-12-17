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

export async function getCustomExportFields(): Promise<CustomExportFieldOption[]> {
  const res = await api.get('/custom-exports/fields')
  const body = unwrap<{ fields?: CustomExportFieldOption[] }>(res.data)
  return body.fields ?? []
}

export async function listCustomExports(): Promise<CustomExportDefinition[]> {
  const res = await api.get('/custom-exports')
  const body = unwrap<{ items?: CustomExportDefinition[]; exports?: CustomExportDefinition[] }>(res.data)
  return body.items ?? body.exports ?? []
}

export async function getCustomExport(id: string): Promise<CustomExportDefinition> {
  const res = await api.get(`/custom-exports/${encodeURIComponent(id)}`)
  const body = unwrap<{ definition?: CustomExportDefinition; export?: CustomExportDefinition } & CustomExportDefinition>(res.data)
  return body.definition ?? body.export ?? body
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
  return unwrap<CustomExportDefinition>(res.data)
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

export async function previewCustomExport(payload: { spec: CustomExportSpec }): Promise<CustomExportPreview> {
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
    spreadsheet?: { url?: string | null }
    spreadsheet_url?: string | null
  }>(res.data)
  return {
    sheets: (body.weeks_synced?.length ?? 0) + (body.sheets_added?.length ?? 0),
    rows: body.requests_sent ?? 0,
    spreadsheetUrl: body.spreadsheet?.url ?? body.spreadsheet_url ?? null,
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
    spreadsheet?: { id: string; url: string }
    spreadsheet_id?: string
    spreadsheet_url?: string
  }>(res.data)
  return {
    spreadsheetId: body.spreadsheet?.id ?? body.spreadsheet_id ?? '',
    spreadsheetUrl: body.spreadsheet?.url ?? body.spreadsheet_url ?? '',
  }
}

export async function disconnectGDrive(): Promise<void> {
  await api.delete('/custom-exports/integrations/google-drive')
}
