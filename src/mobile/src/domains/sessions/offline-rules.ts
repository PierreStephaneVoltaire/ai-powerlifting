export function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, ordered(item)]),
    )
  }
  return value
}

export function mutationFingerprint(method: string, url: string, data: unknown): string {
  return JSON.stringify([method.toUpperCase(), url, ordered(data)])
}

export function isNonRetryableMutationStatus(status: number | undefined): boolean {
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 401 && status !== 403 && status !== 408 && status !== 429
}

export function isQueueableMutation(method: string, url: string, data: unknown): boolean {
  const verb = method.toUpperCase()
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(verb) || typeof data !== 'object' || data === null || Array.isArray(data)) return false
  const body = data as Record<string, unknown>
  const hasSessionId = typeof body.session_id === 'string' && body.session_id.trim().length > 0
  if (/^\/sessions\//.test(url) && !(verb === 'POST' && /^\/sessions\/[^/]+$/.test(url)) && !hasSessionId) return false
  if (/^\/programs\/[^/]+\/designer\//.test(url) && !hasSessionId) return false
  return /^\/competitions\/[^/]+(?:\/complete)?$/.test(url) || /^\/sessions\//.test(url) || /^\/programs\/[^/]+\/(meta|body-weight|phases|lift-profiles|archive|unarchive|blocks\/transition|designer\/)/.test(url) || /^\/(maxes|supplements|diet-notes|block-notes)\//.test(url) || /^\/attempts\//.test(url)
}
