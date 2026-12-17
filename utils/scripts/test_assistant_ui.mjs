import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../src/package.json', import.meta.url))
const { chromium } = require('@playwright/test')
const { createServer } = await import(new URL('../../src/node_modules/vite/dist/node/index.js', import.meta.url))
const testPage = process.env.ASSISTANT_TEST_PAGE || 'supplements'
const program = {
  meta: { current_block_id: 'active', blocks: [{ id: 'past', name: 'Past block', status: 'completed' }, { id: 'active', status: 'active' }] },
  sessions: [], phases: [],
  supplement_phases: [{ phase: 1, phase_name: 'Past protocol', block_id: 'past', items: [] }],
}
const phase = { phase: 5, phase_name: 'Off season', block_id: 'active', start_week: 1, end_week: 5, items: [{ name: 'Recorded item', dose: 'Recorded dose' }] }
const proposal = { id: 'proposal', operation: testPage === 'biometrics' ? 'diet_notes_update' : 'supplement_phases_update', summary: 'Create current phase', target_id: 'active', state: 'pending', destructive: false, diff: { phases: [phase] } }
const progress = { stage: 'Checking', text: 'First reasoning.\n' + 'Readable reasoning line.\n'.repeat(80), updated_at: new Date().toISOString() }
const turns = []
let job
const jobs = new Map()
let submitted = 0
let programReads = 0
const browserErrors = []
const source = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider } from '@mantine/core'
import { createMemoryRouter, RouterProvider } from 'react-router'
import '/src/index.css'
import '/src/i18n'
import { AuthProvider, useAuth } from '/src/auth/AuthProvider'
import { useProgramStore } from '/src/store/programStore'
import SupplementsPage from '/src/pages/SupplementsPage'
import BiometricsPage from '/src/pages/BiometricsPage'
import AssistantConversationsPage from '/src/pages/AssistantConversationsPage'
import AppShell from '/src/components/layout/AppShell'
useProgramStore.setState({ program: ${JSON.stringify(program)} })
const Page = location.search ? AssistantConversationsPage : ${testPage === 'biometrics' ? 'BiometricsPage' : 'SupplementsPage'}
function Ready() { return useAuth().loading ? null : location.search ? <AppShell><Page /></AppShell> : <Page /> }
const router = createMemoryRouter([{ path: '*', element: <AuthProvider><Ready /></AuthProvider> }], { initialEntries: [location.search ? '/assistant' : '/${testPage}'] })
createRoot(document.getElementById('root')).render(<MantineProvider><RouterProvider router={router} /></MantineProvider>)
`
process.chdir(fileURLToPath(new URL('../../src/frontend', import.meta.url)))
const server = await createServer({
  root: fileURLToPath(new URL('../../src/frontend', import.meta.url)),
  server: { host: '127.0.0.1', port: 5184, strictPort: true },
  plugins: [{ name: 'assistant-test', resolveId: (id) => id === '/__assistant_test__.tsx' ? id : null, load: (id) => id === '/__assistant_test__.tsx' ? source : null }],
})
await server.listen()
let browser
let page
try {
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => browserErrors.push(error.message))
  await page.route(url => url.pathname === '/__assistant_test__', async (route) => route.fulfill({
    contentType: 'text/html',
    body: await server.transformIndexHtml('/__assistant_test__', '<html><body><div id="root"></div><script type="module" src="/__assistant_test__.tsx"></script></body></html>'),
  }))
  await page.route('http://127.0.0.1:5184/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    let result
    if (path === '/api/auth/me') result = { person_pk: 'p', mapped_pk: 'a', own_athlete_pk: 'a', user: { username:'test', groups:[], roles: ['athlete'], active_role: 'athlete', display_name: 'Test' }, access: { permissions: ['program:read', 'program:write', 'weight-log:read', 'weight-log:write', 'goals:read', 'goals:write'] }, onboarding: { is_onboarded: true } }
    else if (path.endsWith('/assistant/conversations')) result = { conversations: [{ id: 'discord-1', kind: 'discord', scope: 'general', label: 'Meet day', updated_at: new Date().toISOString() }] }
    else if (path.endsWith('/history/discord-1')) result = { turns: [{ id: 'discord-turn', status: 'succeeded', content: { request: 'How did it go?', reply: '**Meet report**' } }] }
    else if (path.endsWith('/history')) {
      const expand = new URL(route.request().url()).searchParams.get('expand')
      result = { turns: turns.map((turn) => ({ ...turn, content: expand === 'all' || expand === turn.id ? turn.content : undefined })), conversation_id: 'conversation' }
    }
    else if (path.endsWith('/clear')) {
      assert.equal(path, '/api/assistant/conversations/general/clear')
      turns.length = 0
      result = { status: 'cleared' }
    }
    else if (path.endsWith('/turns') && route.request().postDataJSON().messages.at(-1)?.content === '/compact') {
      job = { id:'digest', job_id:'digest', status:'running', compact:true, proposals:[] }
      result = job
      jobs.set(job.id, { ...job, status:'succeeded', result:{ content:'Saved training summary' } })
      turns.splice(0, turns.length, { id:'digest',status:'succeeded',created_at:new Date().toISOString(),
        content:{request:'/compact', reply:'Saved training summary'} })
    }
    else if (path.endsWith('/turns')) {
      submitted += 1
      job = { id: `turn-${submitted}`, job_id: `turn-${submitted}`, status: 'running', proposals: submitted === 1 ? [proposal] : [], progress: submitted === 1 ? progress : { ...progress, text: 'New request thinking.' } }
      jobs.set(job.id, job)
      turns.unshift({ id: job.id, status: 'running', created_at: new Date().toISOString(), summary: 'Request', content: { request: 'Create current phase', reply: '', progress: job.progress, proposals: job.proposals } })
      result = job
    } else if (path.endsWith('/approve')) {
      proposal.state = 'approved'
      setTimeout(() => {
        proposal.state = 'committed'
        program.supplement_phases.push(phase)
        program.diet_notes = [{ date: '2026-11-16', notes: 'Refreshed nutrition note', block_id: 'active' }]
        job = { ...job, status: 'succeeded', result: { content: 'Phase created.' } }
        jobs.set(job.id, job)
        Object.assign(turns.find((turn) => turn.id === job.id), { status: 'succeeded', summary: 'Created phase', content: { request: 'Create current phase', reply: 'Phase created.', progress, proposals: [proposal] } })
      }, 300)
      result = proposal
    } else if (path.endsWith('/cancel')) {
      job = { ...job, status: 'cancelled' }
      jobs.set(job.id, job)
      turns.find((turn) => turn.id === job.id).status = 'cancelled'
      result = job
    } else if (path.includes('/assistant/jobs/')) result = jobs.get(path.split('/').at(-1))
    else if (path === '/api/programs/current') {
      programReads += 1
      result = { data: program }
    } else throw new Error(`Unexpected API request: ${path}`)
    await route.fulfill({ json: result })
  })
  await page.goto('http://127.0.0.1:5184/__assistant_test__')
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  const panel = page.getByRole('dialog')
  const send = panel.getByRole('button', { name: 'Send', exact: true })
  await page.getByPlaceholder('Ask your assistant...').fill('Create current phase')
  assert.ok(await send.evaluate(node => getComputedStyle(node).getPropertyValue('--control-size-md').trim()), 'SDK control tokens must be present inside chat')
  assert.equal(await page.locator('body').evaluate(node => getComputedStyle(node).getPropertyValue('--control-size-md').trim()), '', 'SDK tokens must stay inside chat')
  assert.ok(await send.evaluate(node => node.offsetWidth >= 28 && node.offsetHeight >= 28), 'SDK control must have a visible target')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('First reasoning.', { exact: false }).waitFor()
  const reasoning = page.getByText('First reasoning.', { exact: false })
  await reasoning.evaluate((node) => { node.parentElement.scrollTop = 0 })
  progress.text += '\nSecond model call.'
  await page.getByText('Second model call.', { exact: false }).waitFor()
  assert.equal(await reasoning.evaluate((node) => node.parentElement.scrollTop), 0, 'stream must not scroll away while reading')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByRole('button', { name: 'Apply change', exact: true }).click()
  await page.keyboard.press('Escape')
  if (testPage === 'biometrics') {
    await page.getByPlaceholder('Notes, observations, how you felt...').waitFor()
    assert.equal(await page.getByPlaceholder('Notes, observations, how you felt...').inputValue(), 'Refreshed nutrition note')
  } else await page.getByText('Off season', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByText('Thinking', { exact: true }).waitFor()
  assert.ok(programReads > 0, 'committed change must reload the program')
  const draft = page.getByRole('textbox', { name: 'Ask your assistant...' })
  await draft.fill('Next')
  await draft.press('Shift+Enter')
  await draft.pressSequentially('message')
  assert.equal(await draft.inputValue(), 'Next\nmessage')
  await draft.press('Enter')
  await page.locator('.assistant-user-message').filter({ hasText: 'Next\nmessage' }).waitFor()
  await page.getByRole('button', { name: 'Thinking', exact: true }).click()
  assert.ok(await page.getByText('First reasoning.', { exact: false }).count() >= 1, 'previous thinking must survive a new message')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.keyboard.press('Escape')
  if (testPage === 'biometrics') {
    assert.equal(await page.getByPlaceholder('Notes, observations, how you felt...').inputValue(), 'Refreshed nutrition note')
  } else await page.getByText('Off season', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Assistant', exact: true }).click()
  await page.getByText('Thinking', { exact: true }).first().waitFor()
  await page.getByText('Phase created.', { exact: true }).waitFor()
  await page.getByText('Applied', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  if (testPage === 'supplements') {
    await page.getByRole('combobox', { name: 'Training block' }).click()
    await page.getByRole('option', { name: 'Past block', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: 'New phase', exact: true }).isDisabled(), true, 'past block must be read-only')
  }
  await page.goto('http://127.0.0.1:5184/__assistant_test__?conversations')
  await page.getByText('Phase created.', { exact: true }).waitFor()
  const light = await page.locator('.assistant-chat').evaluate(node => getComputedStyle(node).backgroundColor)
  await page.getByRole('textbox', { name: 'Ask your assistant...' }).fill('Keep my draft')
  await page.getByRole('button', { name: /Meet day/ }).click()
  await page.locator('.assistant-answer strong').filter({ hasText: 'Meet report' }).waitFor()
  assert.equal(await page.getByRole('textbox').count(), 0, 'shared Discord history has no composer')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 844 })
  for (let index = 0; index < 18; index += 1) {
    const id = `history-${index}`
    jobs.set(id, { id, job_id: id, status: 'succeeded', proposals: [] })
    turns.push({ id, status: 'succeeded', created_at: new Date().toISOString(), summary: 'Training response', content: {
      request: `Training question ${index}`, reply: 'Keep your warm-up sets easy and leave enough recovery between attempts. '.repeat(12),
    } })
  }
  await page.getByRole('combobox', { name: 'Conversations' }).selectOption('')
  await page.getByRole('textbox', { name: 'Ask your assistant...' }).waitFor()
  await page.locator('.assistant-chat[data-theme="dark"]:visible').waitFor()
  assert.notEqual(await page.locator('.assistant-chat:visible').evaluate(node => getComputedStyle(node).backgroundColor), light)
  assert.equal(await page.getByRole('textbox', { name: 'Ask your assistant...' }).inputValue(), 'Keep my draft')
  const scroll = page.locator('.assistant-transcript')
  await page.waitForFunction(() => {
    const node = document.querySelector('.assistant-transcript')
    return node.scrollHeight > node.clientHeight
  })
  const outerScroll = await page.evaluate(() => document.scrollingElement.scrollTop)
  const before = await scroll.evaluate(node => node.scrollTop)
  await scroll.hover()
  await page.mouse.wheel(0, -1200)
  await page.waitForFunction(value => document.querySelector('.assistant-transcript').scrollTop < value, before)
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop), outerScroll, 'transcript scroll stays inside chat on phone')
  const composer = await page.getByRole('textbox', { name: 'Ask your assistant...' }).boundingBox()
  const footer = await page.locator('footer').boundingBox()
  assert.ok(composer.y + composer.height <= footer.y, 'composer remains above mobile navigation')
  assert.ok(await page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight + 1), 'chat fits the viewport without scrolling the document')
  assert.ok(await page.locator('.assistant-chat').evaluate(node => node.scrollWidth <= node.clientWidth), 'chat fits a phone viewport')
  await page.setViewportSize({ width: 320, height: 480 })
  await page.getByTestId('global-assistant-button').click()
  const drawer = page.getByRole('dialog')
  const drawerScroll = drawer.locator('.assistant-transcript')
  await drawer.locator('article').first().waitFor({state:'attached'})
  await page.waitForFunction(() => {
    const node = document.querySelector('[role="dialog"] .assistant-transcript')
    return node && node.scrollTop > 0 && node.scrollHeight > node.clientHeight
  })
  const drawerTop = await drawerScroll.evaluate(node => node.scrollTop)
  await drawerScroll.hover()
  await page.mouse.wheel(0, -600)
  await page.waitForFunction(top => document.querySelector('[role="dialog"] .assistant-transcript').scrollTop < top, drawerTop)
  const drawerInput = await drawer.getByRole('textbox').boundingBox()
  assert.ok(drawerInput.y + drawerInput.height <= 480, 'drawer composer fits a short phone viewport')
  await page.keyboard.press('Escape')
  await drawer.waitFor({state:'hidden'})
  await page.getByRole('button', {name:'Chat commands'}).click()
  await page.getByRole('menuitem', {name:/compact/}).click()
  const command = page.getByRole('textbox', {name:'Ask your assistant...'})
  assert.equal(await command.inputValue(), '/compact')
  await command.press('Enter')
  await page.getByText('Saved training summary', {exact:true}).waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.assistant-workspace .assistant-turn').length === 1)
  await command.fill('/clear')
  page.once('dialog', dialog => dialog.dismiss())
  await command.press('Enter')
  assert.equal(await command.inputValue(), '/clear')
  page.once('dialog', dialog => dialog.accept())
  await command.press('Enter')
  await page.locator('.assistant-empty p').waitFor()
  await page.reload()
  await page.locator('.assistant-empty p').waitFor()
  assert.equal(await page.locator('.assistant-turn').count(), 0)
  assert.deepEqual(browserErrors, [])
  console.log(`PASS ${testPage}: approval refresh, progress, history, keyboard controls, archive switching, transcript scrolling, and mobile dark mode`)
} catch (error) {
  console.error({ browserErrors, submitted, programReads, job: job?.status, proposal: proposal.state, alerts: await page?.getByRole('alert', { includeHidden: true }).allTextContents(), text: (await page?.locator('body').innerText().catch(() => '')).slice(-2500) })
  throw error
} finally {
  await browser?.close()
  await server.close()
}
