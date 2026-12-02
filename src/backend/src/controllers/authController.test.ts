import assert from 'node:assert/strict'
import test from 'node:test'
import type { Request, Response } from 'express'
import { buildSignUpUrl, signUp } from './authController'
import { AppError } from '../middleware/errorHandler'

test('buildSignUpUrl builds relative application launch redirect on Authentik enrollment', () => {
  const url = buildSignUpUrl('https://auth.nolift.training/application/o/nolift-powerlifting/', 'nolift-powerlifting')
  assert.equal(
    url,
    'https://auth.nolift.training/if/flow/nolift-enrollment/?next=%2Fapplication%2Flaunch%2Fnolift-powerlifting%2F',
  )
})

test('buildSignUpUrl rejects missing or malformed issuer configuration', () => {
  for (const [issuer, clientId] of [
    ['', 'nolift-powerlifting'],
    ['https://auth.nolift.training/application/o/nolift-powerlifting/', ''],
    ['not-a-url', 'nolift-powerlifting'],
  ]) {
    assert.throws(
      () => buildSignUpUrl(issuer, clientId),
      (err: unknown) => err instanceof AppError && err.statusCode === 503 && err.code === 'AUTH_UNAVAILABLE',
    )
  }
})

test('signUp redirects 302 to Authentik enrollment flow', () => {
  const previousIssuer = process.env.AUTHENTIK_ISSUER_URL
  const previousClient = process.env.AUTHENTIK_CLIENT_ID
  process.env.AUTHENTIK_ISSUER_URL = 'https://auth.example/application/o/nolift-powerlifting/'
  process.env.AUTHENTIK_CLIENT_ID = 'nolift-powerlifting'
  try {
    let status = 0
    let location = ''
    const res = {
      redirect(code: number, url: string) {
        status = code
        location = url
      },
    } as unknown as Response
    signUp({} as Request, res)
    assert.equal(status, 302)
    assert.equal(
      location,
      'https://auth.example/if/flow/nolift-enrollment/?next=%2Fapplication%2Flaunch%2Fnolift-powerlifting%2F',
    )
  } finally {
    if (previousIssuer === undefined) delete process.env.AUTHENTIK_ISSUER_URL
    else process.env.AUTHENTIK_ISSUER_URL = previousIssuer
    if (previousClient === undefined) delete process.env.AUTHENTIK_CLIENT_ID
    else process.env.AUTHENTIK_CLIENT_ID = previousClient
  }
})
