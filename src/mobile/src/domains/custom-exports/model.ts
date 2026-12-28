import type {
  CustomExportColumnMapping,
  CustomExportDatasets,
  CustomExportDestination,
  CustomExportLayout,
  CustomExportMapping,
  CustomExportPreview,
  CustomExportPreviewSheet,
  CustomExportSpec,
  CustomExportVerdict,
} from '@powerlifting/types'

export type DatasetKey = keyof CustomExportDatasets
export type MappingDatasetKey = CustomExportMapping['dataset']
export type WriteMode = CustomExportDestination['write_mode']
export type VideoLinkMode = 'file' | 'day_folder'

export interface UploadedTemplateFile {
  uri: string
  name: string
  mimeType?: string
}

export interface DriveSettingsPatch {
  write_mode: WriteMode
  sync_videos: boolean
  drive_base_path: string
  video_link_mode: VideoLinkMode
}

export interface HumanizedValidation {
  valid: boolean
  confidence: CustomExportVerdict['confidence']
  blockers: string[]
  warnings: string[]
  hasSpec: boolean
}

export const DEFAULT_DATASETS: CustomExportDatasets = {
  sessions: true,
  biometrics: false,
  supplements: false,
  logs: false,
  block_notes: false,
  diet_notes: false,
  weight_log: false,
}

export const DEFAULT_SPEC: CustomExportSpec = {
  version: 1,
  format: 'xlsx',
  datasets: { ...DEFAULT_DATASETS },
  layout: { mode: 'one_sheet_per_week', week_sheet_pattern: 'Week {week}', week_sheets: {} },
  protected_ranges: [],
  mappings: [],
  text_template: null,
  replace_existing: false,
}

export const OPTIONAL_DATASET_KEYS: DatasetKey[] = [
  'biometrics',
  'supplements',
  'block_notes',
  'diet_notes',
  'weight_log',
]

export const MAPPING_DATASET_KEYS: MappingDatasetKey[] = [
  'sessions',
  'biometrics',
  'supplements',
  'block_notes',
  'diet_notes',
  'weight_log',
]

export function normalizeDatasets(input: Partial<CustomExportDatasets> | undefined): CustomExportDatasets {
  return {
    sessions: true,
    biometrics: Boolean(input?.biometrics),
    supplements: Boolean(input?.supplements),
    logs: Boolean(input?.logs),
    block_notes: Boolean(input?.block_notes),
    diet_notes: Boolean(input?.diet_notes),
    weight_log: Boolean(input?.weight_log),
  }
}

export function normalizeSpec(input: Partial<CustomExportSpec> | undefined): CustomExportSpec {
  const layout = input?.layout ?? DEFAULT_SPEC.layout
  return {
    version: input?.version ?? 1,
    format: input?.format ?? 'xlsx',
    datasets: normalizeDatasets(input?.datasets),
    layout: {
      mode: layout.mode ?? 'one_sheet_per_week',
      week_sheet_pattern: layout.week_sheet_pattern,
      template_week_sheet: layout.template_week_sheet,
      summary_sheets: layout.summary_sheets ? [...layout.summary_sheets] : undefined,
      week_sheets: layout.week_sheets ? { ...layout.week_sheets } : {},
    },
    protected_ranges: Array.isArray(input?.protected_ranges) ? [...input.protected_ranges] : [],
    mappings: Array.isArray(input?.mappings) ? input.mappings.map((mapping) => ({
      ...mapping,
      columns: Array.isArray(mapping.columns) ? mapping.columns.map((column) => ({ ...column })) : [],
    })) : [],
    text_template: input?.text_template ?? null,
    replace_existing: Boolean(input?.replace_existing),
  }
}

export function activeDatasetKeys(datasets: CustomExportDatasets): DatasetKey[] {
  const ordered: DatasetKey[] = [
    'sessions',
    'biometrics',
    'supplements',
    'block_notes',
    'diet_notes',
    'weight_log',
    'logs',
  ]
  return ordered.filter((key) => Boolean(datasets[key]))
}

export function toggleDataset(datasets: CustomExportDatasets, key: DatasetKey): CustomExportDatasets {
  if (key === 'sessions') return { ...datasets, sessions: true }
  return { ...datasets, [key]: !datasets[key] }
}

export function hasDriveSettings(patch: DriveSettingsPatch): boolean {
  return Boolean(patch.sync_videos || patch.drive_base_path.trim())
}

export function buildDestinationPayload(
  existing: CustomExportDestination | null,
  patch: DriveSettingsPatch,
  forceCreate = false,
): CustomExportDestination | null {
  const basePath = patch.drive_base_path.trim()
  if (!existing && !forceCreate && !hasDriveSettings(patch)) return null
  return {
    provider: 'google_sheets',
    spreadsheet_id: existing?.spreadsheet_id ?? '',
    spreadsheet_title: existing?.spreadsheet_title ?? '',
    spreadsheet_url: existing?.spreadsheet_url ?? '',
    write_mode: patch.write_mode,
    template_source_sheet: existing?.template_source_sheet ?? '',
    week_hashes: existing?.week_hashes ?? {},
    last_synced_at: existing?.last_synced_at ?? '',
    drive_base_folder_id: existing?.drive_base_folder_id,
    drive_base_folder_name: existing?.drive_base_folder_name,
    drive_base_folder_url: existing?.drive_base_folder_url,
    drive_base_path: basePath,
    sync_videos: patch.sync_videos,
    video_link_mode: patch.video_link_mode,
    video_folder_ids: existing?.video_folder_ids,
    video_links: existing?.video_links,
  }
}

export function driveSettingsFromDestination(destination: CustomExportDestination | null): DriveSettingsPatch {
  return {
    write_mode: destination?.write_mode ?? 'sync_missing_weeks',
    sync_videos: Boolean(destination?.sync_videos),
    drive_base_path: destination?.drive_base_path ?? '',
    video_link_mode: destination?.video_link_mode ?? 'file',
  }
}

export function humanizeValidationMessage(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return 'Could not read this template. Try uploading an .xlsx file or adjusting your mappings manually.'
  if (/template inspection is missing/i.test(trimmed)) {
    return 'Could not read your workbook tabs and headers. Re-upload the .xlsx file and try validating again.'
  }
  if (/customexportspec/i.test(trimmed) || /no export instructions were provided/i.test(trimmed)) {
    return 'Could not suggest mappings from this template automatically. Add a short note about what to fill, or add mappings below.'
  }
  if (/merged cells cannot be checked/i.test(trimmed)) {
    return 'Could not check merged cells or formulas in this file. Verify your mappings in Preview before exporting.'
  }
  return trimmed
    .replace(/\bCustomExportSpec\b/g, 'export setup')
    .replace(/\btemplate_expected\b/g, 'template file')
    .replace(/\breplace_existing\b/g, 'replace existing cells')
}

export function summarizeValidationVerdict(verdict: CustomExportVerdict): HumanizedValidation {
  return {
    valid: Boolean(verdict.valid),
    confidence: verdict.confidence ?? 'low',
    blockers: (verdict.blockers ?? []).map(humanizeValidationMessage),
    warnings: (verdict.warnings ?? []).map(humanizeValidationMessage),
    hasSpec: Boolean(verdict.spec),
  }
}

export function applyVerdictSpec(current: CustomExportSpec, verdict: CustomExportVerdict): CustomExportSpec {
  if (!verdict.spec) return current
  const incoming = normalizeSpec(verdict.spec)
  return {
    ...incoming,
    datasets: {
      ...incoming.datasets,
      sessions: true,
      block_notes: incoming.datasets.block_notes || current.datasets.block_notes,
      diet_notes: incoming.datasets.diet_notes || current.datasets.diet_notes,
      biometrics: incoming.datasets.biometrics || current.datasets.biometrics,
      supplements: incoming.datasets.supplements || current.datasets.supplements,
      weight_log: incoming.datasets.weight_log || current.datasets.weight_log,
      logs: incoming.datasets.logs || current.datasets.logs,
    },
    replace_existing: false,
  }
}

export function setWeekSheet(layout: CustomExportLayout, week: string, sheetName: string): CustomExportLayout {
  const cleanWeek = week.trim()
  const cleanSheet = sheetName.trim()
  if (!cleanWeek || !cleanSheet) return layout
  return {
    ...layout,
    week_sheets: {
      ...(layout.week_sheets ?? {}),
      [cleanWeek]: cleanSheet,
    },
  }
}

export function removeWeekSheet(layout: CustomExportLayout, week: string): CustomExportLayout {
  const next = { ...(layout.week_sheets ?? {}) }
  delete next[week]
  return {
    ...layout,
    week_sheets: next,
  }
}

export function createMapping(input: {
  dataset: MappingDatasetKey
  week?: string
  sheetTarget: string
  col: string
  header: string
  field: string
  unit?: 'kg' | 'lb'
}): CustomExportMapping | null {
  const sheetTarget = input.sheetTarget.trim()
  const col = input.col.trim().toUpperCase()
  const field = input.field.trim()
  if (!sheetTarget || !col || !field) return null
  const column: CustomExportColumnMapping = {
    col,
    header: input.header.trim() || field,
    field,
    ...(input.unit ? { unit: input.unit } : {}),
  }
  const week = input.week?.trim()
  return {
    dataset: input.dataset,
    ...(week ? { week } : {}),
    sheet_target: sheetTarget,
    granularity: 'exercise',
    group_by: 'day_of_week',
    overflow_policy: 'truncate_with_warning',
    columns: [column],
  }
}

export function addMapping(mappings: CustomExportMapping[], next: CustomExportMapping): CustomExportMapping[] {
  return [...mappings, next]
}

export function removeMapping(mappings: CustomExportMapping[], index: number): CustomExportMapping[] {
  return mappings.filter((_, idx) => idx !== index)
}

export function normalizePreviewSheets(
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

export function normalizePreview(body: {
  sheets?: CustomExportPreviewSheet[] | Record<string, string[][]>
  warnings?: string[]
  truncated?: boolean
  conflicts?: string[]
  would_overwrite?: number
}): CustomExportPreview {
  return {
    sheets: normalizePreviewSheets(body.sheets),
    warnings: body.warnings ?? [],
    truncated: Boolean(body.truncated),
    conflicts: Array.isArray(body.conflicts) ? body.conflicts : [],
    would_overwrite: typeof body.would_overwrite === 'number' ? body.would_overwrite : 0,
  }
}

export function needsOverwriteConfirmation(
  preview: CustomExportPreview | null,
  replaceExisting: boolean,
): boolean {
  if (replaceExisting) return true
  if (!preview) return false
  return Boolean((preview.would_overwrite ?? 0) > 0 || (preview.conflicts?.length ?? 0) > 0)
}
