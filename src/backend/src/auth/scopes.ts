export const SCOPES = ['profile', 'program', 'sessions', 'competition', 'federation', 'glossary', 'goals', 'calculations', 'performance', 'weight-log', 'templates', 'imports', 'lift-profiles', 'analytics', 'videos', 'settings', 'grants', 'operator'] as const
export type Scope = (typeof SCOPES)[number]
export type Access = 'read' | 'write'
export type HttpMethod = 'GET' | 'HEAD' | 'OPTIONS' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
const ROUTE_SCOPES: Record<string, Scope> = {
  programs: 'program', sessions: 'sessions', exercises: 'glossary', maxes: 'performance', weight: 'weight-log',
  supplements: 'program', 'diet-notes': 'program', 'block-notes': 'program', competitions: 'competition',
  goals: 'goals', federations: 'federation', analytics: 'analytics', videos: 'videos',
  templates: 'templates', export: 'program', import: 'imports', grants: 'grants', settings: 'settings', onboarding: 'settings', setup: 'settings', stats: 'analytics', jobs: 'settings', assistant: 'settings', 'custom-frames': 'analytics', 'custom-exports': 'program',
}

const READ_ONLY_POSTS = new Set(['/api/analytics/analysis/sections/queue', '/api/analytics/block-comparison', '/api/analytics/block-comparison/ai', '/api/custom-frames/preview', '/api/custom-exports/preview', '/api/custom-exports/validate'])

export function isReadOnlyPost(method: string, path: string): boolean {
  if (method !== 'POST') return false
  if (READ_ONLY_POSTS.has(path)) return true
  return /^\/api\/custom-frames\/[^/]+\/run$/.test(path)
}

export function findRouteRule(method: HttpMethod, path: string, query: Record<string, unknown> = {}): { scope: Scope; access: Access } | null {
  const segments = path.split('/').filter(Boolean)
  if (segments[0] !== 'api') return null
  let scope = ROUTE_SCOPES[segments[1]]
  if (segments[1] === 'programs' && segments[3] === 'lift-profiles') scope = 'lift-profiles'
  if (segments[1] === 'grants' && segments.length > 2 && !path.endsWith('/requests/revoke')) scope = 'settings'
  if (segments[1] === 'stats' && segments[2] === 'categories') scope = 'settings'
  if (!scope) return null
  let access: Access = ['GET', 'HEAD', 'OPTIONS'].includes(method) ? 'read' : 'write'
  if (segments[1] === 'templates' && segments[3] === 'apply') access = 'read'
  if (segments[1] === 'templates' && segments[3] === 'evaluate') access = 'read'
  const report = /\/(program-evaluation|correlation|ai-analysis|ai)$/.test(path)
  if (report) access = (query.cacheOnly === 'true' || query.cache_only === 'true' || (path.endsWith('/ai-analysis') && query.refresh === 'false')) && query.refresh !== 'true' ? 'read' : 'write'
  if (isReadOnlyPost(method, path)) access = 'read'
  if (query.refresh === 'true') access = 'write'
  return { scope, access }
}
