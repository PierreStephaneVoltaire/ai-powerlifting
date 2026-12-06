import { apiUrl } from '@/api/env'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type ApiQuery = Record<string, string | number | boolean | undefined>

export interface RequestOptions {
  method?: HttpMethod
  query?: URLSearchParams | ApiQuery
  body?: unknown
  signal?: AbortSignal
  headers?: Record<string, string>
}

interface Envelope<T> {
  data?: T
  error?: string
  code?: string
  details?: unknown
}

const STATUS_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  422: 'unprocessable',
  429: 'rate_limited',
  500: 'server_error',
  502: 'bad_gateway',
  503: 'service_unavailable',
  504: 'gateway_timeout',
}

function serializeQuery(query: URLSearchParams | ApiQuery): string {
  if (query instanceof URLSearchParams) return query.toString()
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value))
  }
  return params.toString()
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, signal, headers } = options
  const queryString = query ? serializeQuery(query) : ''
  const url = queryString ? `${apiUrl(path)}?${queryString}` : apiUrl(path)

  let response: Response
  try {
    response = await fetch(url, {
      method,
      signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    throw new ApiError(0, 'network_error', error instanceof Error ? error.message : 'Network request failed')
  }

  const text = await response.text()
  let envelope: Envelope<T> | undefined
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text)
      envelope = parsed && typeof parsed === 'object' ? (parsed as Envelope<T>) : undefined
    } catch {
      envelope = undefined
    }
  }

  const errorMessage = envelope && typeof envelope.error === 'string' ? envelope.error : ''
  if (!response.ok || errorMessage) {
    const code = (envelope && envelope.code) || STATUS_CODES[response.status] || `http_${response.status}`
    throw new ApiError(response.status, code, errorMessage || text || response.statusText || 'Request failed')
  }

  if (envelope && 'data' in envelope) return envelope.data as T
  return envelope as T
}