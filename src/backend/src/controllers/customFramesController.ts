import type { NextFunction, Request, Response } from 'express'
import { AppError } from '../middleware/errorHandler'
import { CustomFramesService, defaultCustomFramesService } from '../services/customFramesService'

function requireAthletePk(req: Request): string {
  const pk = req.mapped_pk
  if (!pk) throw new AppError('Authenticated Athlete scope required', 401, 'AUTH_REQUIRED')
  return pk
}

function assertWritable(req: Request): void {
  if (!req.user || !req.actor_mapped_pk) {
    throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  }
  if (req.readOnly) {
    throw new AppError('Read-only access: writes are not permitted', 403, 'READ_ONLY')
  }
}

export function createCustomFramesController(service: CustomFramesService = defaultCustomFramesService) {
  return {
    getTemplates(_req: Request, res: Response, next: NextFunction): void {
      try {
        res.json({ data: service.getTemplatesAndSchema(), error: null })
      } catch (err) {
        next(err)
      }
    },

    async listMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pk = requireAthletePk(req)
        const metrics = await service.listMetrics(pk)
        res.json({ data: { metrics }, error: null })
      } catch (err) {
        next(err)
      }
    },

    async listMetricVersions(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pk = requireAthletePk(req)
        const versions = await service.listMetricVersions(pk, String(req.params.metricId || ''))
        res.json({ data: { metric_id: req.params.metricId, versions }, error: null })
      } catch (err) {
        next(err)
      }
    },

    async createMetric(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        assertWritable(req)
        const pk = requireAthletePk(req)
        const created = await service.createMetricVersion(pk, req.body || {})
        res.status(201).json({ data: created, error: null })
      } catch (err) {
        next(err)
      }
    },

    async previewFrame(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.user || !req.actor_mapped_pk) {
          throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
        }
        const pk = requireAthletePk(req)
        const result = await service.previewFrame(pk, req.body || {})
        res.json({ data: result, error: null })
      } catch (err) {
        next(err)
      }
    },

    async runMetric(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.user || !req.actor_mapped_pk) {
          throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
        }
        const pk = requireAthletePk(req)
        const result = await service.runMetric(pk, String(req.params.metricId || ''), req.body || {})
        res.json({ data: result, error: null })
      } catch (err) {
        next(err)
      }
    },

    async startBacktest(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        assertWritable(req)
        const pk = requireAthletePk(req)
        const job = await service.startBacktest(pk, String(req.params.metricId || ''), req.body || {})
        res.status(202).json({ data: job, error: null })
      } catch (err) {
        next(err)
      }
    },

    async getBacktestJob(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pk = requireAthletePk(req)
        const job = await service.getBacktestJob(pk, String(req.params.jobId || ''))
        res.json({ data: job, error: null })
      } catch (err) {
        next(err)
      }
    },
  }
}
