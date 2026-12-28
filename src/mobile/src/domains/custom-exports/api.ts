import * as Sharing from 'expo-sharing'
import type {
  CustomExportDatasets,
  CustomExportDefinition,
  CustomExportDestination,
  CustomExportFieldOption,
  CustomExportPreview,
  CustomExportPreviewSheet,
  CustomExportSpec,
  CustomExportVerdict,
  GoogleDriveConnection,
} from '@powerlifting/types'
import { apiOrigin } from '@/api/env'
import { ApiError, apiRequest } from '@/api/http'
import { getAccessToken } from '@/domains/auth'
import { getSelectedAthlete } from '@/domains/entry'
import { normalizePreview, type UploadedTemplateFile } from './model'

const BASE = '/api/custom-exports'

export interface RunCustomExportPayload {
  id?: string
  spec?: CustomExportSpec
  destination?: CustomExportDestination | null
  templateFile?: UploadedTemplateFile | null
  replace_existing?: boolean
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

function appendTemplateFile(form: FormData, file: UploadedTemplateFile): void {
  form.append('file', {
    uri: file.uri,
    name: file.name,
    type: file.mimeType || 'application/octet-stream',
  } as unknown as Blob)
}

function buildFormData(fields: {
  file?: UploadedTemplateFile | null
  name?: string
  instructions?: string
  template_expected?: boolean
  export_id?: string
  mode?: 'download' | 'google_sheets'
  format?: CustomExportSpec['format']
  datasets?: CustomExportDatasets
  spec?: CustomExportSpec
  destination?: CustomExportDestination | null
  replace_existing?: boolean
}): FormData {
  const form = new FormData()
  if (fields.file) appendTemplateFile(form, fields.file)
  if (fields.template_expected) form.append('template_expected', 'true')
  if (fields.name !== undefined) form.append('name', fields.name)
  if (fields.instructions !== undefined && fields.instructions.trim()) {
    form.append('instructions', fields.instructions.trim())
  }
  if (fields.export_id) form.append('export_id', fields.export_id)
  if (fields.mode) form.append('mode', fields.mode)
  if (fields.format) form.append('format', fields.format)
  if (fields.datasets) form.append('datasets', JSON.stringify(fields.datasets))
  if (fields.spec) {
    const specPayload: CustomExportSpec = fields.replace_existing !== undefined
      ? { ...fields.spec, replace_existing: fields.replace_existing }
      : fields.spec
    form.append('spec', JSON.stringify(specPayload))
  }
  if (fields.destination !== undefined) {
    form.append('destination', JSON.stringify(fields.destination))
  }
  if (fields.replace_existing === true) {
    form.append('replace_existing', 'true')
  }
  return form
}

async function requestMultipart<T>(path: string, method: 'POST' | 'PUT', form: FormData): Promise<T> {
  const response = await fetch(`${apiOrigin}${path}`, {
    method,
    headers: authHeaders(),
    body: form,
  })
  const text = await response.text()
  let parsed: Record<string, unknown> | undefined
  if (text) {
    try {
      const value: unknown = JSON.parse(text)
      parsed = value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
    } catch {
      parsed = undefined
    }
  }
  const errorMessage = parsed && typeof parsed.error === 'string' ? parsed.error : ''
  if (!response.ok || errorMessage) {
    const code = (parsed && typeof parsed.code === 'string' ? parsed.code : `http_${response.status}`)
    throw new ApiError(response.status, code, errorMessage || text || response.statusText || 'Request failed')
  }
  if (parsed && 'data' in parsed && parsed.data !== undefined) {
    return parsed.data as T
  }
  return parsed as T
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

export async function validateCustomExportTemplate(payload: {
  file: UploadedTemplateFile
  instructions?: string
  datasets?: CustomExportDatasets
  spec?: CustomExportSpec
  format?: CustomExportSpec['format']
}): Promise<CustomExportVerdict> {
  const form = buildFormData({
    file: payload.file,
    template_expected: true,
    instructions: payload.instructions,
    datasets: payload.datasets,
    spec: payload.spec,
    format: payload.format,
  })
  const body = await requestMultipart<{ verdict?: CustomExportVerdict } & CustomExportVerdict>(
    `${BASE}/validate`,
    'POST',
    form,
  )
  return body.verdict ?? body
}

export async function saveCustomExport(payload: {
  id?: string
  name: string
  spec: CustomExportSpec
  destination?: CustomExportDestination | null
  templateFile?: UploadedTemplateFile | null
}): Promise<CustomExportDefinition> {
  const path = payload.id ? `${BASE}/${encodeURIComponent(payload.id)}` : BASE
  const method = payload.id ? 'PUT' : 'POST'
  if (payload.templateFile) {
    const form = buildFormData({
      file: payload.templateFile,
      export_id: payload.id,
      name: payload.name,
      spec: payload.spec,
      destination: payload.destination ?? null,
    })
    return normalizeRecord(await requestMultipart<CustomExportDefinition>(path, method, form))
  }
  return normalizeRecord(
    await apiRequest<CustomExportDefinition>(path, {
      method,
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

export async function updateCustomExportDestination(
  id: string,
  payload: {
    name?: string
    spec?: CustomExportSpec
    destination: CustomExportDestination | null
    templateFile?: UploadedTemplateFile | null
  },
): Promise<CustomExportDefinition> {
  const path = `${BASE}/${encodeURIComponent(id)}`
  if (payload.templateFile) {
    const form = buildFormData({
      file: payload.templateFile,
      name: payload.name,
      spec: payload.spec,
      destination: payload.destination,
    })
    return normalizeRecord(await requestMultipart<CustomExportDefinition>(path, 'PUT', form))
  }
  return normalizeRecord(
    await apiRequest<CustomExportDefinition>(path, {
      method: 'PUT',
      headers: authHeaders(),
      body: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.spec !== undefined ? { spec: payload.spec } : {}),
        destination: payload.destination,
      },
    }),
  )
}

export async function deleteCustomExport(id: string): Promise<void> {
  await apiRequest<unknown>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() })
}

export async function previewCustomExport(payload: {
  export_id?: string
  datasets?: CustomExportDatasets
  spec: CustomExportSpec
  destination?: CustomExportDestination | null
  templateFile?: UploadedTemplateFile | null
  replace_existing?: boolean
}): Promise<CustomExportPreview> {
  const replaceExisting = Boolean(payload.replace_existing)
  const specPayload: CustomExportSpec = { ...payload.spec, replace_existing: replaceExisting }
  type PreviewBody = {
    sheets?: CustomExportPreviewSheet[] | Record<string, string[][]>
    warnings?: string[]
    truncated?: boolean
    conflicts?: string[]
    would_overwrite?: number
  }
  const body = payload.templateFile
    ? await requestMultipart<PreviewBody>(
        `${BASE}/preview`,
        'POST',
        buildFormData({
          file: payload.templateFile,
          export_id: payload.export_id,
          datasets: payload.datasets ?? specPayload.datasets,
          spec: specPayload,
          format: specPayload.format,
          destination: payload.destination ?? null,
          replace_existing: replaceExisting,
        }),
      )
    : await apiRequest<PreviewBody>(`${BASE}/preview`, {
        method: 'POST',
        headers: authHeaders(),
        body: {
          ...(payload.export_id ? { export_id: payload.export_id } : {}),
          datasets: payload.datasets ?? specPayload.datasets,
          spec: specPayload,
          format: specPayload.format,
          destination: payload.destination ?? null,
          replace_existing: replaceExisting,
        },
      })
  return normalizePreview(body)
}

export async function runCustomExportSync(payload: RunCustomExportPayload): Promise<CustomExportSyncResult> {
  const replaceExisting = Boolean(payload.replace_existing)
  const specPayload = payload.spec ? { ...payload.spec, replace_existing: replaceExisting } : undefined
  type SyncBody = {
    sheets_added?: string[]
    weeks_synced?: string[]
    requests_sent?: number
    spreadsheet?: { spreadsheet_url?: string | null; url?: string | null }
    spreadsheet_url?: string | null
    url?: string | null
    videos_uploaded?: number
  }
  const body = payload.templateFile
    ? await requestMultipart<SyncBody>(
        runTarget(payload),
        'POST',
        buildFormData({
          file: payload.templateFile,
          mode: 'google_sheets',
          spec: specPayload,
          destination: payload.destination,
          replace_existing: replaceExisting,
        }),
      )
    : await apiRequest<SyncBody>(runTarget(payload), {
        method: 'POST',
        headers: authHeaders(),
        body: {
          mode: 'google_sheets',
          ...(specPayload ? { spec: specPayload } : {}),
          ...(payload.destination !== undefined ? { destination: payload.destination } : {}),
          replace_existing: replaceExisting,
        },
      })
  return {
    sheets: (body.weeks_synced?.length ?? 0) + (body.sheets_added?.length ?? 0),
    rows: body.requests_sent ?? 0,
    spreadsheetUrl: body.spreadsheet?.spreadsheet_url ?? body.spreadsheet?.url ?? body.spreadsheet_url ?? body.url ?? null,
    videosUploaded: body.videos_uploaded ?? 0,
  }
}

export async function runCustomExportDownload(payload: RunCustomExportPayload): Promise<CustomExportDownloadResult> {
  const replaceExisting = Boolean(payload.replace_existing)
  const specPayload = payload.spec ? { ...payload.spec, replace_existing: replaceExisting } : undefined
  const response = payload.templateFile
    ? await fetch(`${apiOrigin}${runTarget(payload)}`, {
        method: 'POST',
        headers: authHeaders(),
        body: buildFormData({
          file: payload.templateFile,
          mode: 'download',
          spec: specPayload,
          destination: payload.destination,
          replace_existing: replaceExisting,
        }),
      })
    : await fetch(`${apiOrigin}${runTarget(payload)}`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'download',
          ...(specPayload ? { spec: specPayload } : {}),
          ...(payload.destination !== undefined ? { destination: payload.destination } : {}),
          replace_existing: replaceExisting,
        }),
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
