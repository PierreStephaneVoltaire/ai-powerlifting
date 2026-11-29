import { Router } from 'express'
import { createCustomFramesController } from '../controllers/customFramesController'
import { CustomFramesService, defaultCustomFramesService } from '../services/customFramesService'

export function createCustomFramesRouter(service: CustomFramesService = defaultCustomFramesService): Router {
  const router = Router()
  const controller = createCustomFramesController(service)

  router.get('/templates', controller.getTemplates)
  router.get('/jobs/:jobId', controller.getBacktestJob)
  router.get('/:metricId/versions', controller.listMetricVersions)
  router.get('/', controller.listMetrics)

  router.post('/preview', controller.previewFrame)
  router.post('/:metricId/run', controller.runMetric)
  router.post('/:metricId/backtest', controller.startBacktest)
  router.post('/', controller.createMetric)

  return router
}

export const customFramesRouter = createCustomFramesRouter()
