import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { ORIGIN_TOKEN, pageRenderer } from './html.mjs'
import { profileApi, renderDirectory, renderProfile, sitemapLoader } from './profiles.mjs'

const DIST = fileURLToPath(new URL('../dist', import.meta.url))
const OAUTH2_PROXY_URL = 'http://oauth2-proxy:4180'
const HTML = 'text/html; charset=utf-8'
const TEXT = 'text/plain; charset=utf-8'
const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=300'
const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': HTML,
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': TEXT,
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function reply(req, res, { body, status = 200, type = HTML, cache = 'no-cache' }) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': cache,
    'Content-Length': Buffer.byteLength(body),
  }).end(req.method === 'HEAD' ? undefined : body)
}

async function serveAsset(req, res, pathname) {
  const file = resolve(DIST, `.${pathname}`)
  if (!file.startsWith(`${DIST}${sep}`) || pathname.split('/').some(part => part.startsWith('.'))) {
    reply(req, res, { status: 404, type: TEXT, body: 'Not found' })
    return true
  }
  const info = await stat(file).catch(error => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
    return null
  })
  if (!info?.isFile()) return false
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  if (req.method === 'HEAD') res.end()
  else await pipeline(createReadStream(file), res)
  return true
}

export async function createFrontendServer({ appDomain = process.env.APP_DOMAIN, apiBaseUrl = process.env.INTERNAL_API_BASE_URL || OAUTH2_PROXY_URL } = {}) {
  if (!appDomain) throw new Error('APP_DOMAIN is required')
  const origin = new URL(`https://${appDomain}`).origin
  const [shell, builtPages, robots] = await Promise.all([
    readFile(`${DIST}/index.html`, 'utf8'),
    readFile(`${DIST}/.public-pages.json`, 'utf8'),
    readFile(`${DIST}/robots.txt`, 'utf8'),
  ])
  const render = pageRenderer(shell)
  const staticPages = Object.fromEntries(Object.entries(JSON.parse(builtPages)).map(([path, page]) => [
    path, render({ ...page, head: page.head.replaceAll(ORIGIN_TOKEN, origin) }),
  ]))
  const robotsText = `${robots.trimEnd()}\n\nSitemap: ${origin}/sitemap.xml\n`
  const api = profileApi(apiBaseUrl)
  const loadSitemap = sitemapLoader(api, origin)
  const profilePages = new Map()

  async function handle(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return reply(req, res, { status: 405, type: TEXT, body: 'Method not allowed' })
    }
    let url, pathname
    try {
      url = new URL(req.url, 'http://localhost')
      pathname = decodeURIComponent(url.pathname)
      if (pathname.includes('\0')) throw new Error('Invalid path')
    } catch {
      return reply(req, res, { status: 400, type: TEXT, body: 'Invalid path' })
    }
    let end = url.pathname.length
    while (end > 1 && url.pathname[end - 1] === '/') end -= 1
    const route = url.pathname.slice(0, end)
    const publicRoute = route.toLowerCase()
    if (Object.hasOwn(staticPages, publicRoute)) return reply(req, res, { body: staticPages[publicRoute] })
    if (route === '/robots.txt') return reply(req, res, { body: robotsText, type: TEXT })
    const profile = /^\/profiles\/([^/]+)$/i.exec(route)
    if (route === '/sitemap.xml' || publicRoute === '/profiles' || profile) {
      try {
        if (route === '/sitemap.xml') {
          return reply(req, res, { body: await loadSitemap(), type: 'application/xml; charset=utf-8', cache: PUBLIC_CACHE })
        }
        if (!profile) return reply(req, res, { body: render(await renderDirectory(api, url.searchParams, origin)) })
        const nickname = decodeURIComponent(profile[1])
        const cacheKey = nickname.toLowerCase()
        const cached = profilePages.get(cacheKey)
        if (cached && cached.expires > Date.now()) return reply(req, res, { body: cached.html, cache: PUBLIC_CACHE })
        if (cached) profilePages.delete(cacheKey)
        const result = await api.detail(nickname)
        const html = render(renderProfile(result, nickname, origin))
        if (!result) return reply(req, res, { body: html, status: 404 })
        if (profilePages.size >= 1_000) profilePages.delete(profilePages.keys().next().value)
        profilePages.set(cacheKey, { html, expires: Date.now() + 60_000 })
        return reply(req, res, { body: html, cache: PUBLIC_CACHE })
      } catch {
        return route === '/sitemap.xml'
          ? reply(req, res, { status: 503, type: TEXT, body: 'Sitemap temporarily unavailable' })
          : reply(req, res, { body: shell })
      }
    }
    if (await serveAsset(req, res, pathname)) return
    if (pathname.startsWith('/assets/')) return reply(req, res, { status: 404, type: TEXT, body: 'Not found' })
    return reply(req, res, { body: shell })
  }

  return createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (res.headersSent || res.destroyed) res.destroy()
      else reply(req, res, { status: 500, type: TEXT, body: 'Internal server error' })
    })
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await createFrontendServer()
  server.listen(3001)
}
