import assert from 'node:assert/strict'
import test from 'node:test'
import { identityFromToken } from './oidcIdentity'

function token(claims: Record<string, unknown>): string {
  return ['header', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'signature'].join('.')
}

test('requires a finite, unexpired numeric token expiry', () => {
  process.env.AUTHENTIK_ISSUER_URL = 'https://auth.example/'
  process.env.AUTHENTIK_CLIENT_ID = 'client'
  const claims = { iss: process.env.AUTHENTIK_ISSUER_URL, aud: 'client', sub: 'subject' }
  assert.throws(() => identityFromToken(token({ ...claims, exp: undefined })), { code: 'AUTH_REQUIRED', statusCode: 401 })
  assert.throws(() => identityFromToken(token({ ...claims, exp: '4102444800' })), { code: 'AUTH_REQUIRED', statusCode: 401 })
  assert.throws(() => identityFromToken(token({ ...claims, exp: 1 })), { code: 'AUTH_REQUIRED', statusCode: 401 })
  assert.equal(identityFromToken(token({ ...claims, exp: 4102444800 })).sub, 'subject')
})
