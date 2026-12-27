import { Router, Request, Response, NextFunction } from 'express'
import { AppError } from '../middleware/errorHandler'
import { defaultLobeHubAdapter } from '../utils/lobehubClient'

const router = Router()

function identity(req: Request): { athlete: string; person: string } {
  if (!req.user) throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  const athlete = req.mapped_pk || ''
  const person = req.actor_mapped_pk || ''
  if (!athlete || !person) throw new AppError('Authenticated Person and Athlete scope required', 401, 'AUTH_REQUIRED')
  return { athlete, person }
}

function checkScope(value: unknown, athlete: string): void {
  if (!value || typeof value !== 'object') return
  for (const [key, item] of Object.entries(value)) {
    if (['athlete', 'pk', 'user_pk', 'mapped_pk', 'person_pk', '_user_pk'].includes(key) && item !== athlete) {
      throw new AppError('Job payload scope conflicts with authenticated Athlete', 403, 'SCOPE_CONFLICT')
    }
    checkScope(item, athlete)
  }
}

function wrap(handler: (req: Request, res: Response) => Promise<void> | void) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res)
    } catch (error) {
      next(error)
    }
  }
}

router.post('/', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  const body = req.body || {}
  if (body.kind !== 'domain' || !body.payload || typeof body.payload.operation !== 'string' || typeof body.payload.domain !== 'string') {
    throw new AppError('A domain operation is required', 422)
  }
  const args = body.payload.arguments && typeof body.payload.arguments === 'object'
    ? (body.payload.arguments as Record<string, unknown>)
    : {}
  checkScope(args, athlete)
  const job = await defaultLobeHubAdapter.submitDomainJob({
    athlete,
    person,
    domain: body.payload.domain,
    operation: body.payload.operation,
    arguments: args,
  })
  res.status(202).json(job)
}))

router.get('/:jobId/result', wrap(async (req, res) => {
  const { athlete } = identity(req)
  const outcome = await defaultLobeHubAdapter.getJobResult(String(req.params.jobId), athlete)
  res.status(outcome.statusCode).json(outcome.body)
}))

router.get('/:jobId', wrap(async (req, res) => {
  const { athlete } = identity(req)
  res.json(await defaultLobeHubAdapter.getJob(String(req.params.jobId), athlete))
}))

router.post('/:jobId/cancel', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  res.json(await defaultLobeHubAdapter.cancelJob(String(req.params.jobId), athlete, person))
}))

export const jobsRouter = router
