const DEFAULT_ORIGIN = 'https://dev.nolift.training'

const ALLOWED_HOSTS = new Set(['dev.nolift.training', 'nolift.training', 'localhost', '127.0.0.1'])

function validateOrigin(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`EXPO_PUBLIC_API_ORIGIN is not a valid URL: ${raw}`)
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error(`EXPO_PUBLIC_API_ORIGIN must use https (http allowed only for localhost): ${raw}`)
  }
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(`EXPO_PUBLIC_API_ORIGIN host is not allowlisted: ${url.hostname}`)
  }
  return url.origin
}

export const apiOrigin: string = validateOrigin(process.env.EXPO_PUBLIC_API_ORIGIN || DEFAULT_ORIGIN)

export function apiUrl(path: string): string {
  return `${apiOrigin}${path.startsWith('/') ? path : `/${path}`}`
}