import assert from 'node:assert/strict'
import test from 'node:test'
import { AppError, errorHandler } from './errorHandler'

function response() {
  return {
    statusCode: 200,
    body: undefined as Record<string, unknown> | undefined,
    status(code: number) { this.statusCode = code; return this },
    json(body: Record<string, unknown>) { this.body = body; return this },
  }
}

test('returns full error message and details for both application and unexpected errors', () => {
  const appResponse = response()
  errorHandler(
    new AppError('Not permitted', 403, 'DENIED', { operation: 'program_get' }),
    {} as never,
    appResponse as never,
    (() => {}) as never,
  )
  assert.equal(appResponse.statusCode, 403)
  assert.deepEqual(appResponse.body, {
    data: null,
    error: 'Not permitted',
    code: 'DENIED',
    details: { operation: 'program_get' },
  })

  const unexpectedResponse = response()
  errorHandler(new Error('DynamoDB TransactionConflict on item 0'), {} as never, unexpectedResponse as never, (() => {}) as never)
  assert.equal(unexpectedResponse.statusCode, 500)
  assert.equal(unexpectedResponse.body?.data, null)
  assert.equal(unexpectedResponse.body?.error, 'DynamoDB TransactionConflict on item 0')
  assert.equal((unexpectedResponse.body?.details as { name?: string })?.name, 'Error')
  assert.equal(typeof (unexpectedResponse.body?.details as { stack?: unknown })?.stack, 'string')
})
