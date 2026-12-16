import type { CustomExportDatasets, CustomExportDestination } from '@powerlifting/types'

export const DATASET_LABELS: Record<keyof CustomExportDatasets, string> = {
  sessions: 'Sessions',
  biometrics: 'Biometrics / Wellness',
  supplements: 'Supplements',
  logs: 'Block & Diet Logs',
  weight_log: 'Weight Log',
}

export const WRITE_MODE_LABELS: Record<CustomExportDestination['write_mode'], string> = {
  sync_missing_weeks: 'Sync missing weeks',
  replace_sheet: 'Replace sheet',
  add_sheet: 'Add sheet',
}
