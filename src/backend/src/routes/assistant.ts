import { Router, Request, Response, NextFunction } from 'express'
import { AppError } from '../middleware/errorHandler'
import { defaultLobeHubAdapter } from '../utils/lobehubClient'

const SCOPES = ['general', 'session-design', 'template-phase', 'goals', 'supplements', 'biometrics', 'research']
const AREAS = ['program']
const MODELS = ['pl-light', 'pl-standard', 'pl-strong']
const REASONING_EFFORTS = ['none', 'low', 'medium', 'high']
const router = Router()

function identity(req: Request): { athlete: string; person: string } {
  if (!req.user) throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  const athlete = req.mapped_pk || ''
  const person = req.actor_mapped_pk || ''
  if (!athlete || !person) throw new AppError('Authenticated Person and Athlete scope required', 401, 'AUTH_REQUIRED')
  return { athlete, person }
}

function conversationScope(req: Request): string {
  const scope = String(req.params.scope)
  if (!SCOPES.includes(scope)) throw new AppError('Unknown assistant scope', 422, 'VALIDATION')
  return scope
}

function conversationId(scope: string, athlete: string, person: string): string {
  return `powerlifting:${athlete}:web:${person}:${scope}`
}

function optionalInt(value: unknown): number | undefined {
  return Number.isInteger(value) && (value as number) >= 0 ? (value as number) : undefined
}

function parseTurnBody(req: Request, scope: string) {
  const { messages, surface, context, model, reasoning_effort } = req.body || {}
  if (!Array.isArray(messages) || messages.length === 0) throw new AppError('messages are required', 422, 'VALIDATION')
  if (surface !== undefined && surface !== scope) throw new AppError('surface must match the scope', 422, 'VALIDATION')
  if (model !== undefined && model !== '' && (typeof model !== 'string' || !MODELS.includes(model))) {
    throw new AppError('Unsupported model override', 422, 'VALIDATION')
  }
  if (reasoning_effort !== undefined && reasoning_effort !== '' && (typeof reasoning_effort !== 'string' || !REASONING_EFFORTS.includes(reasoning_effort))) {
    throw new AppError('Unsupported thinking level', 422, 'VALIDATION')
  }
  const source = context && typeof context === 'object' ? context : {}
  const clean: Record<string, unknown> = {}
  if (typeof source.session_date === 'string') clean.session_date = source.session_date
  if (typeof source.template_sk === 'string') clean.template_sk = source.template_sk
  if (typeof source.area === 'string' && AREAS.includes(source.area)) clean.area = source.area
  const sessionIndex = optionalInt(source.session_index)
  const exerciseIndex = optionalInt(source.exercise_index)
  if (sessionIndex !== undefined) clean.session_index = sessionIndex
  if (exerciseIndex !== undefined) clean.exercise_index = exerciseIndex
  return {
    messages,
    context: clean,
    model: model || undefined,
    reasoning_effort: reasoning_effort || undefined,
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

router.get('/conversations', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  res.json(await defaultLobeHubAdapter.listConversations(athlete, person))
}))

router.post('/conversations/:scope/clear', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  const scope = conversationScope(req)
  const result = await defaultLobeHubAdapter.clearTopic(conversationId(scope, athlete, person), { athlete, person, scope })
  res.json(result)
}))

router.post('/conversations/:scope/compact', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  const scope = conversationScope(req)
  const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions : undefined
  const job = await defaultLobeHubAdapter.compactTopic(conversationId(scope, athlete, person), {
    athlete,
    person,
    scope,
    instructions,
  })
  res.status(202).json(job)
}))

router.post('/conversations/:scope/turns', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  const scope = conversationScope(req)
  const turn = parseTurnBody(req, scope)
  const outcome = await defaultLobeHubAdapter.submitTurn({
    conversationId: conversationId(scope, athlete, person),
    athlete,
    person,
    scope,
    ...turn,
  })
  res.status(outcome.statusCode).json(outcome.body)
}))

router.get('/conversations/:scope/history', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  const scope = conversationScope(req)
  const limit = typeof req.query.limit === 'string' && req.query.limit ? req.query.limit : undefined
  const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : undefined
  const history = await defaultLobeHubAdapter.fetchTopicHistory(conversationId(scope, athlete, person), {
    athlete,
    person,
    limit,
    before,
  })
  res.json(history)
}))

router.get('/jobs/:id/result', wrap(async (req, res) => {
  const { athlete } = identity(req)
  const outcome = await defaultLobeHubAdapter.getJobResult(String(req.params.id), athlete)
  res.status(outcome.statusCode).json(outcome.body)
}))

router.get('/jobs/:id', wrap(async (req, res) => {
  const { athlete } = identity(req)
  res.json(await defaultLobeHubAdapter.getJob(String(req.params.id), athlete))
}))

router.post('/jobs/:id/cancel', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  res.json(await defaultLobeHubAdapter.cancelJob(String(req.params.id), athlete, person))
}))

router.post('/proposals/:id/approve', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  const target = typeof req.body?.target === 'string' ? req.body.target : undefined
  res.json(await defaultLobeHubAdapter.decideProposal(String(req.params.id), 'approved', athlete, person, target))
}))

router.post('/proposals/:id/reject', wrap(async (req, res) => {
  const { athlete, person } = identity(req)
  res.json(await defaultLobeHubAdapter.decideProposal(String(req.params.id), 'rejected', athlete, person))
}))

export const assistantRouter = router
