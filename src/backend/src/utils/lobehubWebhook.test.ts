import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import {
  buildInboundWebhookMessage,
  getSignedLobeHubWebhook,
  parseLobeHubCallback,
  postSignedLobeHubWebhook,
  signLobeHubWebhook,
  verifyLobeHubWebhook,
} from './lobehubWebhook'

const SECRET = 'whsec_test_1234567890'
const NOW = 1_800_000_000

test('signLobeHubWebhook signs ts.rawBody with HMAC-SHA256 hex prefixed by v1=', () => {
  const rawBody = JSON.stringify({ event: 'message.created', text: 'hello coach' })
  const signed = signLobeHubWebhook(rawBody, SECRET, NOW)
  const expected = `v1=${createHmac('sha256', SECRET).update(`${NOW}.${rawBody}`).digest('hex')}`

  assert.equal(signed.timestamp, String(NOW))
  assert.equal(signed.signature, expected)
})

test('verifyLobeHubWebhook accepts valid signature within 300s including boundary', () => {
  const rawBody = '{"event":"bot.ping"}'
  const signedAtNow = signLobeHubWebhook(rawBody, SECRET, NOW)
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, signedAtNow.signature, signedAtNow.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: true, timestamp: NOW },
  )

  const signedAtBoundary = signLobeHubWebhook(rawBody, SECRET, NOW - 300)
  assert.deepEqual(
    verifyLobeHubWebhook(Buffer.from(rawBody, 'utf8'), signedAtBoundary.signature, signedAtBoundary.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: true, timestamp: NOW - 300 },
  )
})

test('verifyLobeHubWebhook rejects replays older than 300s and future timestamps beyond 300s', () => {
  const rawBody = '{"event":"bot.ping"}'
  const stale = signLobeHubWebhook(rawBody, SECRET, NOW - 301)
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, stale.signature, stale.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: false, reason: 'timestamp_out_of_range' },
  )

  const future = signLobeHubWebhook(rawBody, SECRET, NOW + 301)
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, future.signature, future.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: false, reason: 'timestamp_out_of_range' },
  )
})

test('verifyLobeHubWebhook rejects tampered body, wrong secret, invalid header, and missing inputs', () => {
  const rawBody = '{"event":"bot.message.created","content":"hi"}'
  const signed = signLobeHubWebhook(rawBody, SECRET, NOW)

  assert.deepEqual(
    verifyLobeHubWebhook('{"event":"bot.message.created","content":"tampered"}', signed.signature, signed.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: false, reason: 'invalid_signature' },
  )
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, signed.signature, signed.timestamp, 'other-secret', { nowSeconds: NOW }),
    { ok: false, reason: 'invalid_signature' },
  )
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, 'bad-format', signed.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: false, reason: 'invalid_signature' },
  )
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, signed.signature, 'not-a-timestamp', SECRET, { nowSeconds: NOW }),
    { ok: false, reason: 'invalid_timestamp' },
  )
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, undefined, signed.timestamp, SECRET, { nowSeconds: NOW }),
    { ok: false, reason: 'missing_headers' },
  )
  assert.deepEqual(
    verifyLobeHubWebhook(rawBody, signed.signature, signed.timestamp, '', { nowSeconds: NOW }),
    { ok: false, reason: 'missing_secret' },
  )
})

test('buildInboundWebhookMessage emits BotWebhookInboundSchema payload', () => {
  const payload = buildInboundWebhookMessage({
    id: 'msg-1',
    conversationId: 'conv-1',
    text: 'hello coach',
    userId: 'person-1',
    userName: 'athlete-1',
  })
  assert.deepEqual(payload, {
    type: 'message',
    message: {
      id: 'msg-1',
      conversationId: 'conv-1',
      isDirect: true,
      text: 'hello coach',
      user: {
        id: 'person-1',
        name: 'athlete-1',
      },
    },
  })
})

test('parseLobeHubCallback accepts BotWebhookOutboundEvent and legacy content fallback', () => {
  const created = parseLobeHubCallback({
    id: 'evt_1',
    type: 'bot.message.created',
    botId: 'nolift-bot',
    createdAt: '2026-12-27T01:00:00Z',
    data: {
      attachments: [],
      conversationId: 'conv-1',
      isDirect: true,
      messageId: 'out_1',
      replyTo: 'msg-1',
      text: 'working on it',
      threadId: 'thread-1',
    },
  })
  assert.equal(created?.event, 'bot.message.created')
  assert.equal(created?.eventId, 'evt_1')
  assert.equal(created?.botId, 'nolift-bot')
  assert.equal(created?.threadId, 'thread-1')
  assert.equal(created?.topicId, 'thread-1')
  assert.equal(created?.replyTo, 'msg-1')
  assert.equal(created?.conversationId, 'conv-1')
  assert.equal(created?.messageId, 'out_1')
  assert.equal(created?.content, 'working on it')
  assert.equal(created?.createdAt, '2026-12-27T01:00:00Z')

  const updated = parseLobeHubCallback({
    event: 'bot.message.updated',
    topicId: 'topic-1',
    jobId: 'job-1',
    status: 'succeeded',
    content: 'final plan',
  })
  assert.equal(updated?.event, 'bot.message.updated')
  assert.equal(updated?.status, 'succeeded')
  assert.equal(updated?.content, 'final plan')

  assert.equal(parseLobeHubCallback({ type: 'bot.ping' })?.event, 'bot.ping')
  assert.equal(parseLobeHubCallback({ event: 'bot.unknown' }), null)
})

test('getSignedLobeHubWebhook signs timestamp.pathname+search for /messages GET', async () => {
  let capturedUrl = ''
  let capturedSig = ''
  let capturedTs = ''
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    capturedUrl = request.url
    capturedSig = request.headers.get('x-lobehub-signature') || ''
    capturedTs = request.headers.get('x-lobehub-timestamp') || ''
    return Response.json({ messages: [] }, { status: 200 })
  }) as typeof fetch

  const result = await getSignedLobeHubWebhook({
    baseUrl: 'http://lobechat.test:3210/',
    botId: 'bot/coach',
    secret: SECRET,
    conversationId: 'powerlifting:athlete-1:web:person-1:general',
    limit: '20',
    before: 'msg-5',
    timestampSeconds: NOW,
    fetchImpl,
  })

  assert.equal(result.status, 200)
  const parsed = new URL(capturedUrl)
  assert.equal(parsed.pathname, '/api/agent/webhooks/custom/bot%2Fcoach/messages')
  assert.equal(parsed.searchParams.get('conversationId'), 'powerlifting:athlete-1:web:person-1:general')
  assert.equal(parsed.searchParams.get('isDirect'), 'true')
  assert.equal(parsed.searchParams.get('limit'), '20')
  assert.equal(parsed.searchParams.get('before'), 'msg-5')
  assert.deepEqual(
    verifyLobeHubWebhook(`${parsed.pathname}${parsed.search}`, capturedSig, capturedTs, SECRET, { nowSeconds: NOW }),
    { ok: true, timestamp: NOW },
  )
})

test('postSignedLobeHubWebhook posts signed raw body to /api/agent/webhooks/custom/<botId>', async () => {
  let capturedUrl = ''
  let capturedRaw = ''
  let capturedSig = ''
  let capturedTs = ''
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    capturedUrl = request.url
    capturedRaw = await request.text()
    capturedSig = request.headers.get('x-lobehub-signature') || ''
    capturedTs = request.headers.get('x-lobehub-timestamp') || ''
    return Response.json({ ok: true, topicId: 'topic-42' }, { status: 202 })
  }) as typeof fetch

  const result = await postSignedLobeHubWebhook({
    baseUrl: 'http://lobechat.test:3210/',
    botId: 'bot/coach',
    secret: SECRET,
    payload: { event: 'message.created', text: 'squat cues' },
    timestampSeconds: NOW,
    fetchImpl,
  })

  assert.equal(result.status, 202)
  assert.equal(capturedUrl, 'http://lobechat.test:3210/api/agent/webhooks/custom/bot%2Fcoach')
  assert.deepEqual(
    verifyLobeHubWebhook(capturedRaw, capturedSig, capturedTs, SECRET, { nowSeconds: NOW }),
    { ok: true, timestamp: NOW },
  )
})
