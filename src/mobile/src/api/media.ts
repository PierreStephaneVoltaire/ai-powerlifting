import { apiOrigin } from '@/api/env'

function encodeKey(s3Key: string): string {
  return s3Key
    .split('/')
    .map(encodeURIComponent)
    .join('/')
}

export function getMediaUrl(s3Key: string | null | undefined, athletePk?: string): string {
  if (!s3Key) return ''
  const domain = s3Key.startsWith('profiles/') ? 'profiles' : 'videos'
  const owner = domain === 'profiles' ? s3Key.split('/')[1] : athletePk || ''
  return `${apiOrigin}/api/${domain}/media/${encodeKey(s3Key)}?athlete=${encodeURIComponent(owner)}`
}

const SERVED_MEDIA_PATH = /^\/api\/(?:profiles|videos)\/media\/([^?]+)/

export function resolveMediaUrl(value: string | null | undefined, athletePk?: string): string {
  if (!value) return ''
  const served = SERVED_MEDIA_PATH.exec(value)
  if (served) return getMediaUrl(served[1].split('/').map(decodeURIComponent).join('/'), athletePk)
  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value)
    return url.hostname.endsWith('.cloudfront.net')
      ? getMediaUrl(decodeURIComponent(url.pathname.slice(1)), athletePk)
      : value
  }
  return getMediaUrl(value, athletePk)
}