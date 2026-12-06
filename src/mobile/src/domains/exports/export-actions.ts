import * as Sharing from 'expo-sharing'
import { downloadExport, isExpiredSessionError, type ExportFormat, type ExportOptions, type ExportResult, type ExportWindow } from './api'

export interface RunExportInput {
  kind: ExportOptions['kind']
  format: ExportFormat
  athletePk?: string | null
  blockKey?: string
  window?: ExportWindow | null
}

export interface RunExportOutcome {
  status: 'shared' | 'saved' | 'expired'
  result?: ExportResult
  fileUri?: string
}

export async function runExport(input: RunExportInput): Promise<RunExportOutcome> {
  try {
    const result = await downloadExport({
      kind: input.kind,
      format: input.format,
      athletePk: input.athletePk,
      blockKey: input.blockKey,
      window: input.window,
    })
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(result.fileUri, { dialogTitle: result.filename, mimeType: result.contentType })
      return { status: 'shared', result, fileUri: result.fileUri }
    }
    return { status: 'saved', result, fileUri: result.fileUri }
  } catch (error) {
    if (isExpiredSessionError(error)) return { status: 'expired' }
    throw error
  }
}
