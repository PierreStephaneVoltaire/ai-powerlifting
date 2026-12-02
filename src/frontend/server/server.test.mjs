import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { createFrontendServer } from './server.mjs'

const publicProfile = {
  nickname: 'test-lifter', display_name: 'Test Lifter', profile_visibility: 'public',
  athlete_pk: 'athlete-fixture', roles: ['athlete', 'coach'], federations: ['Test Federation'],
  weight_class_kg: 83, tags: ['raw'],
}

function data(res, value) {
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: value, error: null }))
}

async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  })
  return `http://127.0.0.1:${server.address().port}`
}

async function start(t, upstream = (_req, res) => res.writeHead(500).end()) {
  const apiBaseUrl = await listen(t, createServer(upstream))
  const server = await createFrontendServer({ appDomain: 'portal.example', apiBaseUrl })
  const origin = await listen(t, server)
  return (path, options) => fetch(`${origin}${path}`, options)
}

test('build renders the home page and complete About content with deployment metadata', async t => {
  const get = await start(t)
  const home = await get('/')
  assert.equal(home.status, 200)
  const html = await home.text()
  assert.match(html, /<h1[^>]*>Powerlifting meet-prep notebook<\/h1>/)
  assert.match(html, /href="\/api\/auth\/signup"/)
  assert.match(html, /href="\/profiles"/)
  assert.match(html, /href="\/about"/)
  assert.match(html, /<title>NoLift — Powerlifting Meet-Prep Portal<\/title>/)
  assert.match(html, /href="https:\/\/portal\.example\/"/)
  assert.match(html, /property="og:url" content="https:\/\/portal\.example\/"/)
  assert.match(html, /"@type":"WebSite"/)
  const about = await get('/about/')
  assert.equal(about.status, 200)
  const body = await about.text()
  assert.match(body, /<h1[^>]*>About the Peaking Portal<\/h1>/)
  assert.match(body, /Mathematical Methodology/)
  assert.match(body, /Variables &amp; Parameters/)
  assert.match(body, /Data we capture/)
  assert.match(body, /Known Imperfections &amp; Limitations/)
  assert.match(body, /name="description" content="Methodology,/)
  assert.match(body, /href="https:\/\/portal\.example\/about"/)
  assert.match(body, /"@type":"AboutPage"/)
  assert.equal((body.match(/<title>/g) ?? []).length, 1)
  assert.equal((body.match(/application\/ld\+json/g) ?? []).length, 1)
  assert.match(body, /#0b1220/)
  assert.equal(await (await get('/about', { headers: { 'User-Agent': 'crawler-test', 'X-Forwarded-Host': 'other.example' } })).text(), body)
})

test('directory and sitemap link only public profiles and follow all sitemap pages', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const requests = []
  const get = await start(t, (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    requests.push(url)
    if (url.pathname !== '/api/profiles/search') return res.writeHead(404).end()
    if (url.searchParams.get('cursor') === 'next&page') {
      return data(res, { profiles: [{ ...publicProfile, nickname: 'another-lifter', display_name: publicProfile.athlete_pk }], next_cursor: null })
    }
    data(res, {
      profiles: [
        publicProfile,
        { nickname: 'hidden-lifter', profile_visibility: 'private' },
        { nickname: 'internal:account-fixture', profile_visibility: 'public' },
      ], next_cursor: 'next&page',
    })
  })
  const directory = await get('/profiles?q=Test&tag=raw&federation=Test+Federation&ignored=secret')
  assert.equal(directory.status, 200)
  const html = await directory.text()
  assert.match(html, /<a href="\/profiles\/test-lifter">Test Lifter \(@test-lifter\)<\/a>/)
  assert.match(html, /Test Federation/)
  assert.match(html, /83 kg/)
  assert.match(html, /Approved tags<\/dt><dd>raw/)
  assert.match(html, /"@type":"CollectionPage"/)
  assert.doesNotMatch(html, /hidden-lifter|account-fixture/)
  assert.match(html, /rel="next" href="\/profiles\?q=Test&amp;tag=raw&amp;federation=Test\+Federation&amp;cursor=next%26page"/)
  assert.deepEqual([...requests[0].searchParams], [['q', 'Test'], ['tag', 'raw'], ['federation', 'Test Federation']])
  const next = await (await get('/profiles?cursor=next%26page')).text()
  assert.match(next, /another-lifter \(@another-lifter\)/)
  assert.doesNotMatch(next, /athlete-fixture/)

  const sitemap = await get('/sitemap.xml')
  assert.equal(sitemap.status, 200)
  assert.match(sitemap.headers.get('Content-Type'), /^application\/xml/)
  assert.match(sitemap.headers.get('Cache-Control'), /public, max-age=60/)
  const xml = await sitemap.text()
  for (const path of ['/', '/about', '/profiles', '/profiles/test-lifter', '/profiles/another-lifter']) {
    assert.ok(xml.includes(`<loc>https://portal.example${path}</loc>`), path)
  }
  assert.doesNotMatch(xml, /hidden-lifter|account-fixture/)
  assert.equal(await (await get('/sitemap.xml')).text(), xml)
  assert.equal(requests.length, 4)
  now += 61_000
  assert.equal(await (await get('/sitemap.xml')).text(), xml)
  assert.equal(requests.length, 6)
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/portal\.example\/sitemap\.xml/)
})

test('profile rendering uses only anonymous reads and caches the public HTML until expiration', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const calls = []
  let published = true
  const get = await start(t, (req, res) => {
    calls.push({ method: req.method, url: req.url, headers: req.headers })
    switch (req.url) {
      case '/api/profiles/test-lifter':
        return data(res, {
          ...publicProfile,
          profile_visibility: published ? 'public' : 'private',
          bio: 'Test bio </script><script>bad()</script>',
          sessions_public: true,
          public_training_summary_enabled: true,
          summary: { total_kg: 600, dots: 400 },
          lift_profiles: [{ lift: 'squat', options: { stance: 'Wide' } }],
          lift_videos: [{ video: { video_id: 'test-video', exercise_name: 'Competition squat' }, exercise_kg: 220 }],
        })
      case '/api/programs/current':
        return data(res, { sessions: [{ date: '2026-11-02', completed: true, notes: 'private note fixture' }] })
      case '/api/analytics/blocks':
        return data(res, [{ blockKey: 'past', isCurrent: false }, { blockKey: 'current', isCurrent: true }])
      case '/api/analytics/blocks/current/analysis':
        return data(res, { block: { label: 'Peaking block' }, historical: { analyticsSummary: { totalVolumeKg: 1_500 } } })
      default:
        return res.writeHead(404).end()
    }
  })
  const response = await get('/profiles/test-lifter', { headers: {
    Cookie: 'client-session=fixture', Authorization: 'Bearer client-fixture', 'X-Auth-Request-User': 'client-fixture',
    'X-Selected-Athlete-Pk': 'client-athlete', 'X-Person-Pk': 'client-fixture', 'X-Custom': 'client-fixture',
  } })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Cache-Control'), /public, max-age=60/)
  const html = await response.text()
  for (const expected of ['<h1>Test Lifter</h1>', '&lt;/script&gt;', '600 kg', 'DOTS', 'Wide', 'Competition squat',
    '2026-11-02', 'Peaking block', '1500 kg', '"@type":"ProfilePage"', 'property="og:type" content="profile"']) {
    assert.ok(html.includes(expected), expected)
  }
  assert.doesNotMatch(html, /<script>bad|private note fixture|athlete-fixture/)
  assert.equal(calls.length, 4)
  for (const { method, url, headers } of calls) {
    assert.equal(method, 'GET')
    assert.equal(headers.accept, 'application/json')
    for (const key of ['cookie', 'authorization', 'x-auth-request-user', 'x-person-pk', 'x-custom']) {
      assert.equal(headers[key], undefined)
    }
    assert.equal(headers['x-selected-athlete-pk'], url.startsWith('/api/profiles/') ? undefined : 'athlete-fixture')
  }

  published = false
  assert.equal(await (await get('/profiles/TEST-LIFTER?section=analysis')).text(), html)
  assert.equal(calls.length, 4)
  now += 61_000
  const hidden = await get('/profiles/test-lifter')
  assert.equal(hidden.status, 404)
  assert.equal(hidden.headers.get('Cache-Control'), 'no-cache')
  const hiddenHtml = await hidden.text()
  assert.match(hiddenHtml, /name="robots" content="noindex, follow"/)
  assert.doesNotMatch(hiddenHtml, /Test Lifter|Test bio/)
  assert.equal(calls.length, 5)
})

test('missing profiles are noindex and disabled publication flags skip training reads', async t => {
  const calls = []
  const get = await start(t, (req, res) => {
    calls.push(req.url)
    if (req.url === '/api/profiles/test-lifter') return data(res, { ...publicProfile, public_training_summary_enabled: true })
    if (req.url === '/api/profiles/no-analysis') return data(res, { ...publicProfile, nickname: 'no-analysis', sessions_public: true })
    if (req.url === '/api/programs/current') return data(res, { sessions: [] })
    res.writeHead(404).end()
  })
  const missing = await get('/profiles/missing')
  assert.equal(missing.status, 404)
  assert.match(await missing.text(), /name="robots" content="noindex, follow"/)
  const profile = await get('/profiles/test-lifter')
  assert.equal(profile.status, 200)
  assert.doesNotMatch(await profile.text(), /Published (training|analysis)/)
  const training = await get('/profiles/no-analysis')
  assert.equal(training.status, 200)
  assert.match(await training.text(), /Published training/)
  assert.deepEqual(calls, ['/api/profiles/missing', '/api/profiles/test-lifter', '/api/profiles/no-analysis', '/api/programs/current'])
})

test('upstream errors and timeouts fall back to the SPA shell and leave sitemap retryable', async t => {
  let directoryAvailable = false
  const get = await start(t, (req, res) => {
    if (req.url === '/api/profiles/slow') return
    if (directoryAvailable) return data(res, { profiles: [publicProfile], next_cursor: null })
    res.writeHead(503).end()
  })
  const privateRoute = await get('/sessions')
  assert.equal(privateRoute.headers.get('Cache-Control'), 'no-cache')
  const shell = await privateRoute.text()
  assert.match(shell, /<div id="root"><\/div>/)
  const template = await get('/designer/templates/20261128T101112.123456Z')
  assert.equal(template.status, 200)
  assert.equal(await template.text(), shell)
  for (const path of ['/profiles', '/profiles/slow']) {
    const response = await get(path, { signal: AbortSignal.timeout(5_000) })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-cache')
    assert.equal(await response.text(), shell)
  }
  assert.equal((await get('/sitemap.xml')).status, 503)
  directoryAvailable = true
  assert.match(await (await get('/sitemap.xml')).text(), /\/profiles\/test-lifter/)
  const asset = await get('/sw.js', { method: 'HEAD' })
  assert.equal(asset.status, 200)
  assert.match(asset.headers.get('Content-Type'), /^text\/javascript/)
  assert.equal(await asset.text(), '')
  assert.equal((await get('/.public-pages.json')).status, 404)
  assert.equal((await get('/%2e%2e%2fserver%2fserver.mjs')).status, 404)
})
