import api from './http'

export type JobStatus = 'queued' | 'starting' | 'running' | 'succeeded' | 'failed' | 'cancel_requested' | 'cancelled' | 'uncertain'
export type Job = {
  job_id: string
  status: JobStatus
  result?: { content?: string | Record<string, unknown> }
  error?: string | { code?: string; message?: string }
}

const TERMINAL_STATUSES = new Set<JobStatus>(['succeeded', 'failed', 'cancelled', 'uncertain'])

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function errorMessage(error: Job['error'], fallback: string): string {
  if (!error) return fallback
  if (typeof error === 'string') return error
  return error.message || error.code || fallback
}

export async function pollJobResult<T = unknown>(jobId: string, options: { intervalMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  const intervalMs = options.intervalMs ?? 2000
  while (true) {
    const response = await api.get<Job>(`/jobs/${encodeURIComponent(jobId)}/result`, { signal: options.signal })
    const job = response.data
    if (response.status === 202 || !TERMINAL_STATUSES.has(job.status)) {
      await sleep(intervalMs, options.signal)
      continue
    }
    if (job.status !== 'succeeded') {
      const message = errorMessage(job.error, `Job ${job.status}`)
      console.error(`[Job ${jobId} ${job.status}]`, { jobId, status: job.status, error: job.error, job })
      throw new Error(message)
    }
    const content = job.result?.content
    if (typeof content === 'string') {
      try {
        return JSON.parse(content) as T
      } catch {
        return content as T
      }
    }
    return (content ?? job) as T
  }
}

export async function cancelJob(jobId: string): Promise<Job> {
  const response = await api.post<Job>(`/jobs/${encodeURIComponent(jobId)}/cancel`)
  return response.data
}
