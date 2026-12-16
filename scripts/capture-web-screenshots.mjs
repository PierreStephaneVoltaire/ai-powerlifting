import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'

const { chromium } = createRequire(new URL('../src/package.json', import.meta.url))('@playwright/test')

const origin = process.env.PL_APP_ORIGIN || 'https://dev.nolift.training'
const outRoot = resolve(process.env.PL_SCREENSHOT_DIR || 'utils/imgs/web')

const PERSONA_SCREENS = {
  public: {
    state: null,
    screens: [
      { name: 'landing', path: '/' },
      { name: 'login', path: '/login' },
    ],
  },
  new: {
    state: process.env.PL_STORAGE_STATE_NEW || '/tmp/nolift-test-session-new.json',
    screens: [
      { name: 'onboarding', path: '/onboarding' },
      { name: 'dashboard-empty', path: '/' },
    ],
  },
  luna: {
    state: process.env.PL_STORAGE_STATE || '/tmp/nolift-test-session.json',
    screens: [
      { name: 'dashboard', path: '/' },
      { name: 'sessions', path: '/sessions' },
      { name: 'list', path: '/list' },
      { name: 'session-detail', dynamic: 'first-session' },
      { name: 'designer', path: '/designer' },
      { name: 'designer-phases', path: '/designer/phases' },
      { name: 'competitions', path: '/designer/competitions' },
      { name: 'goals', path: '/designer/goals' },
      { name: 'glossary', path: '/designer/glossary' },
      { name: 'templates', path: '/designer/templates' },
      { name: 'analysis-weekly', path: '/analysis?type=weekly&view=raw', maxHeight: 1600 },
      { name: 'analysis-weekly-charts', path: '/analysis?type=weekly&view=graph', maxHeight: 1600 },
      { name: 'analysis-blocks', path: '/analysis?type=blocks', maxHeight: 1600 },
      { name: 'analysis-compare', path: '/analysis?type=compare', maxHeight: 1600 },
      { name: 'analysis-maxes', path: '/analysis?type=maxes', maxHeight: 1600 },
      { name: 'lift-profile-squat', path: '/lift-profiles/squat' },
      { name: 'supplements', path: '/supplements' },
      { name: 'notes', path: '/notes' },
      { name: 'assistant', path: '/assistant' },
      { name: 'profile', path: '/profile' },
      { name: 'settings', path: '/settings' },
      { name: 'custom-exports', path: '/custom-exports' },
    ],
  },
  coach: {
    state: process.env.PL_STORAGE_STATE_COACH || '/tmp/nolift-test-session-coach.json',
    screens: [
      { name: 'coach-roster', path: '/roster' },
      { name: 'coach-inbox', path: '/inbox' },
    ],
  },
}

function parseArgs(argv) {
  const opts = { personas: ['public', 'luna', 'new', 'coach'], screens: null }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--persona' && argv[i + 1]) opts.personas = argv[++i].split(',')
    else if (argv[i] === '--screens' && argv[i + 1]) opts.screens = new Set(argv[++i].split(','))
  }
  return opts
}

async function waitForLoaded(page) {
  await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {})
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    const busy = await page.evaluate(() => {
      const text = document.body?.innerText || ''
      const hasLoadingText = /\bLoading(?:\s+lift\s+data)?\.\.\./i.test(text)
      const loaders = document.querySelectorAll('.mantine-Loader-root, [aria-busy="true"]').length
      return hasLoadingText || loaders > 0
    })
    if (!busy) break
    await page.waitForTimeout(400)
  }
  await page.waitForTimeout(600)
}

async function capturePage(page, screen, dest) {
  if (screen.maxHeight) {
    const height = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 1600))
    await page.setViewportSize({ width: 1440, height: Math.max(900, height) })
    await page.waitForTimeout(200)
    await page.screenshot({ path: dest, fullPage: false })
    await page.setViewportSize({ width: 1440, height: 900 })
    return
  }
  await page.screenshot({ path: dest, fullPage: true })
}

async function resolveFirstSessionPath(page) {
  await page.goto(`${origin}/session/2026-12-07`, { waitUntil: 'networkidle', timeout: 30000 })
  await waitForLoaded(page)
  const picker = page.locator('button:has-text("·")').first()
  if (await picker.isVisible().catch(() => false)) {
    await picker.click()
    await waitForLoaded(page)
  }
  return new URL(page.url()).pathname
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  mkdirSync(outRoot, { recursive: true })

  const browser = await chromium.launch({ headless: true })
  const failures = []
  try {
    for (const personaName of opts.personas) {
      const cfg = PERSONA_SCREENS[personaName]
      if (!cfg) throw new Error(`Unknown persona: ${personaName}`)
      if (cfg.state && !existsSync(cfg.state)) {
        console.warn(`Skipping ${personaName}: missing session state ${cfg.state}`)
        continue
      }
      const screens = opts.screens ? cfg.screens.filter(s => opts.screens.has(s.name)) : cfg.screens
      if (screens.length === 0) continue

      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: 'dark',
        ...(cfg.state ? { storageState: cfg.state } : {}),
      })
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem('mantine-color-scheme-value', 'dark')
          const raw = window.localStorage.getItem('pl-settings')
          const parsed = raw ? JSON.parse(raw) : { state: {}, version: 0 }
          parsed.state = { ...(parsed.state || {}), theme: 'dark' }
          window.localStorage.setItem('pl-settings', JSON.stringify(parsed))
        } catch {}
      })
      const page = await context.newPage()
      for (const screen of screens) {
        const pageErrors = []
        const onError = err => pageErrors.push(err.message)
        page.on('pageerror', onError)
        try {
          const targetPath = screen.dynamic === 'first-session'
            ? await resolveFirstSessionPath(page)
            : screen.path
          await page.goto(`${origin}${targetPath}`, { waitUntil: 'networkidle', timeout: 30000 })
          await waitForLoaded(page)
          const dest = resolve(outRoot, `${screen.name}.png`)
          await capturePage(page, screen, dest)
          console.log(`Captured web/${screen.name}.png (${personaName}, ${targetPath})`)
          if (pageErrors.length > 0) {
            failures.push(`web/${screen.name}: ${pageErrors.join('; ')}`)
          }
        } catch (err) {
          failures.push(`web/${screen.name}: ${err.message}`)
        } finally {
          page.off('pageerror', onError)
        }
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }

  if (failures.length > 0) {
    console.error('Screenshot verification failures:\n' + failures.join('\n'))
    process.exit(1)
  }
}

await main()
