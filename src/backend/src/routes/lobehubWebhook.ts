import express, { Router } from 'express'
import { defaultLobeHubAdapter } from '../utils/lobehubClient'

const router = Router()

router.post('/', express.raw({ type: 'application/json', limit: '2mb' }), (req, res) => {
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : typeof req.body === 'string'
      ? Buffer.from(req.body, 'utf8')
      : Buffer.from('')
  const result = defaultLobeHubAdapter.handleWebhookCallback({
    rawBody,
    signatureHeader: req.header('X-LobeHub-Signature') ?? undefined,
    timestampHeader: req.header('X-LobeHub-Timestamp') ?? undefined,
  })
  res.status(result.statusCode).json(result.body)
})

export const lobehubWebhookRouter = router
