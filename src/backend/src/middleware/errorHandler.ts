import { Request, Response, NextFunction } from 'express'
import { logger } from '../utils/logger'

export class AppError extends Error {
  statusCode: number
  code?: string
  details?: unknown
  current_revision?: number
  current_record?: unknown

  constructor(message: string, statusCode: number = 500, code?: string, details?: unknown) {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.details = details
    this.name = 'AppError'
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) { _next(err); return }
  const knownError = err instanceof AppError
  const statusCode = knownError ? err.statusCode || 500 : 500
  const message = err instanceof Error
    ? err.message || 'Internal Server Error'
    : typeof err === 'string' && err.trim()
      ? err
      : 'Internal Server Error'
  const code = knownError
    ? err.code
    : err instanceof Error && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : undefined
  const details = knownError && err.details !== undefined
    ? err.details
    : err instanceof Error
      ? { name: err.name, stack: err.stack }
      : err !== undefined
        ? { raw: err }
        : undefined

  logger.error({ err, statusCode }, message)

  res.status(statusCode).json({
    data: null,
    error: message,
    ...(knownError && err.current_revision !== undefined ? { current_revision: err.current_revision, current_record: err.current_record } : {}),
    ...(code ? { code } : {}),
    ...(details !== undefined ? { details } : {}),
  })
}
