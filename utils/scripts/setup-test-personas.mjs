import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { request } = createRequire(new URL('../../src/package.json', import.meta.url))('@playwright/test')
const origin = process.env.PL_APP_ORIGIN || 'https://dev.nolift.training'

function runningAuthentikWorker() {
  const list = spawnSync(
    'kubectl',
    ['get', 'pods', '-n', 'powerlifting', '--field-selector=status.phase=Running', '-o', 'name'],
    { encoding: 'utf8' },
  )
  if (list.status !== 0) throw new Error(`kubectl get pods failed: ${list.stderr.trim()}`)
  const pod = list.stdout
    .split('\n')
    .map(line => line.trim())
    .find(name => name.includes('authentik-worker'))
  if (!pod) throw new Error('No Running authentik-worker pod found in namespace powerlifting')
  return pod
}

function ensureAuthentikUsers() {
  const pod = runningAuthentikWorker()
  const code = [
    'from authentik.core.models import User',
    "luna = User.objects.get(username='acceptance-luna-20260915')",
    "for uname, name, email in [('acceptance-new-athlete', 'Acceptance New Athlete', 'acceptance-new-athlete@nolift.local'), ('acceptance-coach', 'Acceptance Coach', 'acceptance-coach@nolift.local')]:",
    "    u, created = User.objects.get_or_create(username=uname, defaults={'name': name, 'email': email, 'is_active': True})",
    '    for g in luna.ak_groups.all(): u.ak_groups.add(g)',
    "    print(f'{uname}: created={created} uid={u.uid}')",
  ].join('\n')
  const res = spawnSync('kubectl', ['exec', '-n', 'powerlifting', pod, '--', 'ak', 'shell', '-c', code], { encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`Authentik user creation failed: ${res.stderr.trim()}`)
  console.log(res.stdout.trim())
}

function mintSession(persona) {
  const res = spawnSync('node', [fileURLToPath(new URL('./test-auth-session.mjs', import.meta.url)), '--persona', persona], { encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`Session mint failed for ${persona}: ${res.stderr.trim()}`)
  console.log(res.stdout.trim())
}

async function apiContext(storageState) {
  return request.newContext({
    baseURL: origin,
    storageState,
    extraHTTPHeaders: { Origin: origin, Referer: `${origin}/` },
  })
}

async function setupCoachAndGrants() {
  mintSession('luna')
  mintSession('coach')
  mintSession('new')

  const coachApi = await apiContext('/tmp/nolift-test-session-coach.json')
  const lunaApi = await apiContext('/tmp/nolift-test-session.json')
  try {
    const coachMe = await (await coachApi.get('/api/auth/me')).json()
    const lunaMe = await (await lunaApi.get('/api/auth/me')).json()

    const onboardResp = await coachApi.put('/api/onboarding/profile', {
      data: {
        display_name: 'Acceptance Coach',
        nickname: 'acceptance-coach',
        roles: ['coach', 'handler'],
        country: 'Canada',
        region: 'ON',
      },
    })
    console.log(`Onboard coach ${coachMe.person_pk}: HTTP ${onboardResp.status()}`)

    const compsResp = await lunaApi.get('/api/competitions')
    const compsBody = await compsResp.json()
    const comps = Array.isArray(compsBody) ? compsBody : (compsBody.data || compsBody.competitions || compsBody.items || [])
    const today = new Date().toISOString().slice(0, 10)
    const upcoming = comps.filter(c => (c.date || c.competition_date || '') >= today)
    const chosen = (upcoming.length > 0 ? upcoming : comps).slice(0, 1)
    const compIds = chosen.map(c => c.competition_id || c.id || c.sk).filter(Boolean)
    console.log(`Tied competition IDs: ${JSON.stringify(compIds)}`)

    for (const relationshipType of ['coach', 'handler']) {
      const reqResp = await lunaApi.post('/api/grants/requests', {
        data: {
          athlete_mapped_pk: lunaMe.person_pk,
          recipient_person_pk: coachMe.person_pk,
          relationship_type: relationshipType,
          tied_competition_ids: compIds,
          idempotency_key: `setup-${relationshipType}-${randomUUID()}`,
        },
      })
      const reqBody = await reqResp.json().catch(() => ({}))
      console.log(`Request ${relationshipType}: HTTP ${reqResp.status()} ${JSON.stringify(reqBody).slice(0, 200)}`)
      const relId = reqBody?.data?.relationship_id || reqBody?.data?.id || reqBody?.relationship_id
      if (relId) {
        const acceptResp = await coachApi.post('/api/grants/requests/respond', {
          data: {
            relationship_id: relId,
            action: 'approve',
            idempotency_key: `accept-${relationshipType}-${randomUUID()}`,
          },
        })
        console.log(`Accept ${relationshipType} (${relId}): HTTP ${acceptResp.status()}`)
      }
    }
  } finally {
    await coachApi.dispose()
    await lunaApi.dispose()
  }
}

ensureAuthentikUsers()
await setupCoachAndGrants()
