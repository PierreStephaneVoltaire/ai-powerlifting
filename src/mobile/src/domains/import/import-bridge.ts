import type { JobResult } from './import-api'
import { cancelJob } from './import-api'

export async function cancelImportJob(jobId: string): Promise<JobResult> {
  return cancelJob(jobId)
}
