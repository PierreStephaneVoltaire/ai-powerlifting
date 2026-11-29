import assert from 'node:assert/strict'
import test from 'node:test'
import { AppError, errorHandler } from './errorHandler'

function response() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { this.statusCode = code; return this },
    json(body: unknown) { this.body = body; return this },
  }
}

test('returns application errors and sanitizes unexpected errors', () => {
  const appResponse = response()
  errorHandler(new AppError('Not permitted', 403, 'DENIED'), {} as never, appResponse as never, (() => {}) as never)
  assert.equal(appResponse.statusCode, 403)
  assert.deepEqual(appResponse.body, { data: null, error: 'Not permitted', code: 'DENIED' })

  const unexpectedResponse = response()
  errorHandler(new Error('private backend detail'), {} as never, unexpectedResponse as never, (() => {}) as never)
  assert.equal(unexpectedResponse.statusCode, 500)
  assert.deepEqual(unexpectedResponse.body, { data: null, error: 'Internal Server Error' })
})
