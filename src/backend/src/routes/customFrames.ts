import { Router, type NextFunction, type Request, type Response } from 'express'
import { authorizeScope } from '../auth/rbac'
import { AppError } from '../middleware/errorHandler'
import { createCustomFramesController } from '../controllers/customFramesController'
import { CustomFramesService, defaultCustomFramesService } from '../services/customFramesService'

function scopeMiddleware(access: 'read' | 'write', requireSignedIn = false) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (requireSignedIn && !req.user) {
        next(new AppError('Sign in required', 401, 'AUTH_REQUIRED'))
        return
      }
      await authorizeScope(req, 'analytics', access)
      if (access === 'write' && req.readOnly) {
        next(new AppError('Read-only access: writes are not permitted', 403, 'READ_ONLY'))
        return
      }
      next()
    } catch (err) {
      next(err)
    }
  }
}

export function createCustomFramesRouter(service: CustomFramesService = defaultCustomFramesService): Router {
  const router = Router()
  const controller = createCustomFramesController(service)

  router.get('/templates', scopeMiddleware('read'), controller.getTemplates)
  router.get('/jobs/:jobId', scopeMiddleware('read'), controller.getBacktestJob)
  router.get('/:metricId/versions', scopeMiddleware('read'), controller.listMetricVersions)
  router.get('/', scopeMiddleware('read'), controller.listMetrics)

  router.post('/preview', scopeMiddleware('read', true), controller.previewFrame)
  router.post('/:metricId/run', scopeMiddleware('read', true), controller.runMetric)
  router.post('/:metricId/backtest', scopeMiddleware('write', true), controller.startBacktest)
  router.post('/', scopeMiddleware('write', true), controller.createMetric)

  return router
}

export const customFramesRouter = createCustomFramesRouter()
