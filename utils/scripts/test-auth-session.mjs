import { spawnSync } from 'node:child_process'
import { chmodSync, closeSync, openSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'

const { chromium } = createRequire(new URL('../../src/package.json', import.meta.url))('@playwright/test')

const PERSONAS = {
  luna: {
    username: 'acceptance-luna-20260915',
    person: 'person_be8959131fea4ca395a38e8f',
    defaultState: '/tmp/nolift-test-session.json',
  },
  new: {
    username: 'acceptance-new-athlete',
    person: null,
    defaultState: '/tmp/nolift-test-session-new.json',
  },
  coach: {
    username: 'acceptance-coach',
    person: null,
    defaultState: '/tmp/nolift-test-session-coach.json',
  },
}

function parsePersona(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--persona' && argv[i + 1]) return argv[i + 1]
    if (argv[i].startsWith('--persona=')) return argv[i].split('=')[1]
  }
  return process.env.PL_TEST_PERSONA || 'luna'
}

const personaKey = parsePersona(process.argv.slice(2))
const persona = PERSONAS[personaKey]
if (!persona) {
  throw new Error(`Unknown persona "${personaKey}". Expected one of: ${Object.keys(PERSONAS).join(', ')}`)
}

const origin = process.env.PL_APP_ORIGIN || 'https://dev.nolift.training'
const state = process.env.PL_STORAGE_STATE || persona.defaultState
const id = `codex-test-${randomUUID()}`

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

const workerPod = runningAuthentikWorker()
const shell = code => {
  const result = spawnSync('kubectl', ['exec', '-n', 'powerlifting', workerPod, '--', 'ak', 'shell', '-c', code], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`Authentik command failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

let browser
try {
  const output = shell(`from authentik.core.models import User, Token, TokenIntents; from django.utils import timezone; from datetime import timedelta; print('CREDENTIAL_RESULT='+Token.objects.create(identifier='${id}', user=User.objects.get(username='${persona.username}'), intent=TokenIntents.INTENT_APP_PASSWORD, expiring=True, expires=timezone.now()+timedelta(minutes=10)).key)`)
  const password = output.match(/CREDENTIAL_RESULT=([^\s]+)/)?.[1]
  if (!password) throw new Error('Could not create test credential')
  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${origin}/oauth2/start`)
  const login = page.locator('input[name="uidField"]')
  await login.fill(persona.username)
  await login.press('Enter')
  await login.waitFor({ state: 'hidden' })
  const passwordInput = page.locator('input[type="password"]:visible').first()
  await passwordInput.fill(password)
  await passwordInput.press('Enter')
  await page.waitForURL(`${origin}/**`, { timeout: 30000 })
  const response = await context.request.get(`${origin}/api/auth/me`)
  const me = await response.json()
  if (!response.ok() || me.readOnly !== false || (persona.person && me.person_pk !== persona.person)) {
    throw new Error(`Login did not resolve expected Person (${JSON.stringify(me)})`)
  }
  closeSync(openSync(state, 'w', 0o600))
  chmodSync(state, 0o600)
  await context.storageState({ path: state })
  console.log(`Authenticated ${persona.username} (${me.person_pk}) -> ${state}`)
} finally {
  await browser?.close()
  shell(`from authentik.core.models import Token; Token.objects.filter(identifier='${id}').delete()`)
}
