import './otel'
import express, { type Express } from 'express'
import cors from 'cors'
import pinoHttp from 'pino-http'
import { logger } from './utils/logger'
import { programsRouter } from './routes/programs'
import { sessionsRouter } from './routes/sessions'
import { exercisesRouter } from './routes/exercises'
import { maxesRouter } from './routes/maxes'
import { weightRouter } from './routes/weight'
import { supplementsRouter } from './routes/supplements'
import { dietNotesRouter } from './routes/dietNotes'
import { blockNotesRouter } from './routes/blockNotes'
import { competitionsRouter } from './routes/competitions'
import { videosRouter } from './routes/videos'
import { analyticsRouter } from './routes/analytics'
import { analyticsServiceRouter } from './routes/analyticsService'
import { exportRouter } from './routes/export'
import { importRouter } from './routes/import'
import { customExportsRouter } from './routes/customExports'
import { templateRouter } from './routes/template'
import { statsRouter } from './routes/stats'
import { authRouter } from './routes/auth'
import { settingsRouter } from './routes/settings'
import { profilesRouter } from './routes/profiles'
import { goalsRouter } from './routes/goals'
import { federationsRouter } from './routes/federations'
import { setupRouter } from './routes/setup'
import { grantsRouter } from './routes/grants'
import { jobsRouter } from './routes/jobs'
import { assistantRouter } from './routes/assistant'
import { lobehubWebhookRouter } from './routes/lobehubWebhook'
import { onboardingRouter } from './routes/onboarding'
import { customFramesRouter } from './routes/customFrames'
import { errorHandler } from './middleware/errorHandler'
import { configureAuthentication, requireUserOptional, requireWriteAuth, resolvePk } from './middleware/auth'
import { configureNativeAuthentication } from './auth/nativeAuth'

import { autoScopeForRoute } from './auth/scope'

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173'

function mountApiRoutes(app: Express): void {
  app.use('/api/auth', authRouter)
  app.use(requireUserOptional, resolvePk)
  app.use(requireWriteAuth)
  app.use('/api/custom-frames', customFramesRouter)
  app.use(autoScopeForRoute())

  app.use('/api/settings', settingsRouter)
  app.use('/api/profiles', profilesRouter)
  app.use('/api/setup', setupRouter)
  app.use('/api/grants', grantsRouter)
  app.use('/api/jobs', jobsRouter)
  app.use('/api/assistant', assistantRouter)
  app.use('/api/onboarding', onboardingRouter)
  app.use('/api/programs', programsRouter)
  app.use('/api/goals', goalsRouter)
  app.use('/api/federations', federationsRouter)
  app.use('/api/sessions', sessionsRouter)
  app.use('/api/exercises', exercisesRouter)
  app.use('/api/maxes', maxesRouter)
  app.use('/api/weight', weightRouter)
  app.use('/api/supplements', supplementsRouter)
  app.use('/api/diet-notes', dietNotesRouter)
  app.use('/api/block-notes', blockNotesRouter)
  app.use('/api/competitions', competitionsRouter)
  app.use('/api/videos', videosRouter)
  app.use('/api/analytics', analyticsServiceRouter)
  app.use('/api/analytics', analyticsRouter)
  app.use('/api/export', exportRouter)
  app.use('/api/import', importRouter)
  app.use('/api/custom-exports', customExportsRouter)
  app.use('/api/templates', templateRouter)
  app.use('/api/stats', statsRouter)

  app.use(errorHandler)
  app.use((_req, res) => {
    res.status(404).json({
      data: null,
      error: 'Not found',
    })
  })
}

function createWebApp(): Express {
  const app = express()
  app.use(pinoHttp({ logger }))
  app.use(cors({
    origin: FRONTEND_URL,
    credentials: true,
  }))
  app.use('/internal/webhooks/lobehub', lobehubWebhookRouter)
  app.use(express.json())
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })
  return app
}

function createNativeApp(): Express {
  const app = express()
  app.use(pinoHttp({ logger }))
  app.use(express.json())
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })
  return app
}

function listen(app: Express, port: string | number, label: string): void {
  app.listen(port, () => {
    logger.info({ port, url: `http://localhost:${port}` }, `${label} started`)
  })
}

async function start() {
  const web = createWebApp()
  await configureAuthentication(web)
  mountApiRoutes(web)
  listen(web, process.env.PORT || 3001, 'Powerlifting API')

  const nativeApiPort = process.env.NATIVE_API_PORT
  if (nativeApiPort) {
    const native = createNativeApp()
    configureNativeAuthentication(native)
    mountApiRoutes(native)
    listen(native, nativeApiPort, 'Powerlifting native API')
  }
}

start().catch((error) => { logger.error({ error }, "API startup failed"); process.exitCode = 1 })