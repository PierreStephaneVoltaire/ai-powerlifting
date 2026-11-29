import { escapeHtml, publicPage, renderHead } from './html.mjs'

export const API_TIMEOUT_MS = 2_500
export const STATIC_ROUTES = ['/', '/about', '/profiles']

function profilePath(nickname) {
  return `/profiles/${encodeURIComponent(nickname)}`
}

function isAccountKey(value, profile) {
  return value === profile.athlete_pk || value === profile.person_pk || /^person_(?:[a-f0-9]{24}|[a-f0-9]{32})$/i.test(value)
}

function hasHandle(profile) {
  const { nickname } = profile
  return typeof nickname === 'string' && /^[a-z0-9_-]{2,32}$/i.test(nickname) && !/^(search|tags|current)$/i.test(nickname) && !isAccountKey(nickname, profile)
}

function displayName(profile) {
  return profile.display_name && !isAccountKey(profile.display_name, profile) ? profile.display_name : profile.nickname
}

export function profileApi(baseUrl) {
  async function get(path, { athlete, optional = false, signal = AbortSignal.timeout(API_TIMEOUT_MS) } = {}) {
    const response = await fetch(new URL(path, baseUrl), {
      headers: { Accept: 'application/json', ...(athlete ? { 'X-Selected-Athlete-Pk': athlete } : {}) },
      redirect: 'error',
      signal,
    })
    if (optional && (response.status === 404 || response.status === 403 || (athlete && response.status === 401))) {
      await response.body?.cancel()
      return null
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Public API returned ${response.status}`)
    }
    const body = await response.json()
    if (body.error || !Object.hasOwn(body, 'data')) throw new Error('Invalid public API response')
    return body.data
  }

  return {
    async search(params) {
      const data = await get(`/api/profiles/search?${params}`)
      if (!Array.isArray(data?.profiles)) throw new Error('Invalid profile search response')
      return { profiles: data.profiles.filter(profile => profile?.profile_visibility === 'public' && hasHandle(profile)), cursor: data.next_cursor }
    },
    async detail(nickname) {
      if (!hasHandle({ nickname })) return null
      const signal = AbortSignal.timeout(API_TIMEOUT_MS)
      const profile = await get(`/api${profilePath(nickname)}`, { optional: true, signal })
      if (!profile || profile.profile_visibility === 'private') return null
      if (profile.profile_visibility !== 'public') throw new Error('Invalid public profile response')
      if (!hasHandle(profile)) return null
      const athlete = profile.athlete_pk
      if (profile.sessions_public !== true || !athlete) return { profile }
      const options = { athlete, optional: true, signal }
      const [program, analysis] = await Promise.all([
        get('/api/programs/current', options),
        profile.public_training_summary_enabled === true ? currentAnalysis(options) : null,
      ])
      return { profile, program, analysis }
    },
  }

  async function currentAnalysis(options) {
    const blocks = await get('/api/analytics/blocks', options)
    const current = blocks?.find(block => block.isCurrent)
    return current ? get(`/api/analytics/blocks/${encodeURIComponent(current.blockKey)}/analysis`, options) : null
  }
}

function details(entries) {
  const rows = entries.filter(([, value]) => value !== '' && value != null)
  return rows.length ? `<dl>${rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>` : ''
}

const kg = value => value == null ? null : `${value} kg`

function federations(profile) {
  return [...new Set([...(profile.federations ?? []), profile.federation, profile.practicing_for].filter(Boolean))]
}

function aboutAthlete(profile) {
  return details([
    ['Roles', profile.roles?.join(', ')],
    ['Federations', federations(profile).join(', ')],
    ['Weight class', kg(profile.weight_class_kg)],
    ['Approved tags', profile.tags?.join(', ')],
  ])
}

function directoryParams(query) {
  const params = new URLSearchParams()
  for (const key of ['q', 'role', 'tag_mode', 'cursor']) {
    const value = query.get(key)
    if (value) params.set(key, value)
  }
  for (const key of ['tag', 'federation']) {
    for (const value of query.getAll(key)) params.append(key, value)
  }
  return params
}

export async function renderDirectory(api, query, origin) {
  const path = '/profiles'
  const params = directoryParams(query)
  const { profiles, cursor } = await api.search(params)
  const cards = profiles.map(profile => `<article>
<h2><a href="${escapeHtml(profilePath(profile.nickname))}">${escapeHtml(displayName(profile))} (@${escapeHtml(profile.nickname)})</a></h2>
${aboutAthlete(profile)}</article>`).join('\n')
  if (cursor) params.set('cursor', cursor)
  const description = 'Browse and filter public powerlifting Athletes and Coaches on NoLift by handle, display name, federation, role, and approved tags.'
  return {
    head: renderHead({
      title: 'Search Public Profiles — NoLift', description, path,
      jsonLd: {
        '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'NoLift Public Profiles Directory',
        url: `${origin}${path}`, description,
        potentialAction: {
          '@type': 'SearchAction', target: `${origin}${path}?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    }, origin),
    body: publicPage(`<h1>Profiles</h1><p>${description}</p>
<form action="/profiles"><label for="profile-search">Handle or display name</label> <input id="profile-search" name="q" value="${escapeHtml(query.get('q') ?? '')}"> <button>Search</button></form>
${cards || '<p>No profiles match these filters.</p>'}
${cursor ? `<a rel="next" href="/profiles?${escapeHtml(params.toString())}">More profiles</a>` : ''}`),
  }
}

function section(title, body) {
  return body ? `<section><h2>${title}</h2>${body}</section>` : ''
}

function renderTraining(path, program, analysis) {
  const sessions = program?.sessions ?? []
  const completed = sessions.filter(session => session.completed || session.status === 'completed')
  const latest = completed.map(session => session.date).sort().at(-1)
  const training = program ? `${details([
    ['Sessions in the current block', sessions.length], ['Completed sessions', completed.length], ['Latest completed session', latest],
  ])}<p><a href="${escapeHtml(path)}?section=sessions">View published sessions</a></p>` : ''
  const summary = analysis?.historical?.analyticsSummary
  const block = analysis ? `${details([
    ['Current block', analysis.block?.label], ['Sessions analyzed', summary?.sessionsAnalyzed],
    ['Training volume', kg(summary?.totalVolumeKg)],
    ['Estimated total change', kg(analysis.historical?.strengthDelta?.total)],
  ])}<p><a href="${escapeHtml(path)}?section=analysis">View published analysis</a></p>` : ''
  return section('Published training', training) + section('Published analysis', block)
}

export function renderProfile(result, nickname, origin) {
  if (!result) {
    const title = 'Profile unavailable — NoLift'
    const description = 'This profile is private or unavailable.'
    return {
      head: renderHead({ title, description, path: profilePath(nickname), robots: 'noindex, follow' }, origin),
      body: publicPage(`<h1>Profile unavailable</h1><p>${description}</p>`),
    }
  }
  const { profile, program, analysis } = result
  const path = profilePath(profile.nickname)
  const display = displayName(profile)
  const name = `${display} (@${profile.nickname})`
  const description = profile.bio?.trim() || `${name} — powerlifting profile on NoLift.`
  const affiliations = federations(profile)
  const summary = profile.summary
  const lifts = (profile.lift_profiles ?? []).map(lift => `<article><h3>${escapeHtml(lift.lift)}</h3>${details([
    ['Volume tolerance', lift.volume_tolerance], ['Estimated 1RM multiplier', lift.e1rm_multiplier],
    ['Stimulus coefficient', lift.stimulus_coefficient], ['Low INOL threshold', lift.inol_low_threshold],
    ['High INOL threshold', lift.inol_high_threshold],
    ...Object.entries(lift.options ?? {}), ['Notes', lift.notes],
  ])}</article>`).join('\n')
  const videos = (profile.lift_videos ?? []).map(({ video, session_date, exercise_kg }) => {
    const label = escapeHtml(video.exercise_name || 'Lift video')
    const query = new URLSearchParams({ video: video.video_id })
    return `<li><a href="${escapeHtml(`${path}?${query}`)}">${label}</a>${session_date ? ` · <time>${escapeHtml(session_date)}</time>` : ''}${exercise_kg == null ? '' : ` · ${escapeHtml(kg(exercise_kg))}`}</li>`
  }).join('\n')
  return {
    head: renderHead({
      title: `${name} — NoLift`, description, path, type: 'profile',
      jsonLd: {
        '@context': 'https://schema.org', '@type': 'ProfilePage', name, url: `${origin}${path}`,
        mainEntity: {
          '@type': 'Person', name: display, alternateName: `@${profile.nickname}`, description,
          url: `${origin}${path}`,
          ...(profile.tags?.length ? { keywords: profile.tags.join(', ') } : {}),
          ...(affiliations.length ? { affiliation: affiliations.map(name => ({ '@type': 'Organization', name })) } : {}),
        },
      },
    }, origin),
    body: publicPage(`<h1>${escapeHtml(display)}</h1><p>@${escapeHtml(profile.nickname)}</p>
${profile.bio ? `<p>${escapeHtml(profile.bio)}</p>` : ''}
${aboutAthlete(profile)}
${section('Published lift totals', details([
    ['Squat', kg(summary?.squat_kg)], ['Bench', kg(summary?.bench_kg)], ['Deadlift', kg(summary?.deadlift_kg)],
    ['Total', kg(summary?.total_kg)], ['DOTS', summary?.dots],
  ]))}
${section('Published lift profiles', lifts)}
${section('Lift videos', videos && `<ul>${videos}</ul>`)}
${renderTraining(path, program, analysis)}`),
  }
}

export function sitemapLoader(api, origin) {
  let cached
  let pending
  return async function loadSitemap() {
    if (cached && cached.expires > Date.now()) return cached.xml
    pending ??= generate().finally(() => { pending = undefined })
    return pending
  }

  async function generate() {
    const paths = new Set(STATIC_ROUTES)
    const seenCursors = new Set()
    const params = new URLSearchParams()
    while (true) {
      const { profiles, cursor } = await api.search(params)
      for (const profile of profiles) paths.add(profilePath(profile.nickname))
      if (!cursor) break
      if (seenCursors.has(cursor)) throw new Error('Profile search repeated its cursor')
      seenCursors.add(cursor)
      params.set('cursor', cursor)
    }
    const entries = [...paths].map(path => `<url><loc>${escapeHtml(`${origin}${path}`)}</loc></url>`)
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`
    cached = { xml, expires: Date.now() + 60_000 }
    return xml
  }
}
