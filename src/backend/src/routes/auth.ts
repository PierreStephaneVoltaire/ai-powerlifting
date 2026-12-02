import { Router } from 'express'
import { listProviders, getMe, logout, signUp } from '../controllers/authController'
import { requireUserOptional, resolvePk } from '../middleware/auth'

export const authRouter = Router()

authRouter.get('/providers', listProviders)
authRouter.get('/signup', signUp)
authRouter.get('/me', requireUserOptional, resolvePk, getMe)
authRouter.post('/logout', logout)
