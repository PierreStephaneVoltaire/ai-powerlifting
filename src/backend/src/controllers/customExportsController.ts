import { Request, Response } from 'express'
import { randomBytes } from 'node:crypto'
import { callOperation } from '../utils/operations'
import { AppError } from '../middleware/errorHandler'

const NONCE_COOKIE = 'nolift_gdrive_nonce'
const NONCE_MAX_AGE_MS = 10 * 60 * 1000
const RETURN_TO = '/custom-exports'

function athletePk(req: Request): string {
  return req.mapped_pk || 'operator'
}

function personPk(req: Request): string {
  return req.actor_mapped_pk || req.mapped_pk || 'operator'
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return value
  }
}

function isProd(): boolean {
  return process.env.NODE_ENV === 'production'
}

function getCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie
  if (!header) return undefined
  const match = header.match(new RegExp(`(?:^|;\\s*)${encodeURIComponent(name)}=([^;]*)`))
  return match ? match[1] : undefined
}

function setNonceCookie(res: Response, nonce: string): void {
  const secure = isProd()
  const parts = [
    `${NONCE_COOKIE}=${encodeURIComponent(nonce)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${NONCE_MAX_AGE_MS / 1000}`,
  ]
  if (secure) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

function clearNonceCookie(res: Response): void {
  const secure = isProd()
  const parts = [
    `${NONCE_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ]
  if (secure) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

async function jsonOperation(req: Request, res: Response, operation: string, payload: Record<string, unknown>): Promise<void> {
  const data = await callOperation(operation, { pk: personPk(req), ...payload })
  res.json(data)
}

export async function getFields(req: Request, res: Response) {
  await jsonOperation(req, res, 'custom_export_fields', {})
}

export async function listCustomExports(req: Request, res: Response) {
  await jsonOperation(req, res, 'custom_export_list', {})
}

export async function getCustomExport(req: Request, res: Response) {
  await jsonOperation(req, res, 'custom_export_get', { export_id: req.params.id })
}

export async function validateTemplate(req: Request, res: Response) {
  const { instructions, datasets, spec, format } = req.body
  const payload: Record<string, unknown> = {}
  if (req.file) {
    payload.base64_content = req.file.buffer.toString('base64')
    payload.filename = req.file.originalname
  }
  if (typeof instructions === 'string') payload.instructions = instructions.slice(0, 4000)
  if (datasets !== undefined) payload.datasets = parseMaybeJson(datasets)
  if (spec !== undefined) payload.spec = parseMaybeJson(spec)
  if (typeof format === 'string') payload.format = format
  const data = await callOperation('custom_export_validate', { pk: personPk(req), ...payload })
  res.json(data)
}

export async function createCustomExport(req: Request, res: Response) {
  const data = await callOperation('custom_export_save', { pk: personPk(req), ...req.body })
  res.status(201).json(data)
}

export async function updateCustomExport(req: Request, res: Response) {
  const data = await callOperation('custom_export_save', { export_id: req.params.id, pk: personPk(req), ...req.body })
  res.json(data)
}

export async function deleteCustomExport(req: Request, res: Response) {
  const data = await callOperation('custom_export_delete', { export_id: req.params.id, pk: personPk(req) })
  res.json(data)
}

export async function previewCustomExport(req: Request, res: Response) {
  const data = await callOperation('custom_export_preview', { pk: athletePk(req), ...req.body })
  res.json(data)
}

export async function runCustomExport(req: Request, res: Response) {
  try {
    const result = await callOperation('custom_export_run', { export_id: req.params.id, pk: athletePk(req), ...req.body })
    if (result && typeof result === 'object' && result.content_base64) {
      const buffer = Buffer.from(result.content_base64, 'base64')
      res.setHeader('Content-Type', (result.mime_type as string | undefined) || (result.content_type as string | undefined) || 'application/octet-stream')
      if (typeof result.content_disposition === 'string' && result.content_disposition) {
        res.setHeader('Content-Disposition', result.content_disposition)
      } else if (typeof result.filename === 'string' && result.filename) {
        res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
      }
      res.end(buffer)
      return
    }
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Run failed: ${err.message}`, 502)
  }
}

export async function getGDriveStatus(req: Request, res: Response) {
  await jsonOperation(req, res, 'custom_export_gdrive_status', {})
}

export async function connectGDrive(req: Request, res: Response) {
  const nonce = randomBytes(16).toString('base64url')
  setNonceCookie(res, nonce)
  const result = await callOperation('custom_export_gdrive_auth_url', {
    person_pk: personPk(req),
    cookie_nonce: nonce,
    return_to: RETURN_TO,
  })
  res.json({ auth_url: result.auth_url })
}

export async function callbackGDrive(req: Request, res: Response) {
  if (!req.user || !req.actor_mapped_pk) throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  const { code, state } = req.query
  const cookie_nonce = getCookie(req, NONCE_COOKIE)
  if (!cookie_nonce) throw new AppError('Missing nonce cookie', 401, 'NONCE_MISSING')
  try {
    await callOperation('custom_export_gdrive_callback', {
      code: typeof code === 'string' ? code : '',
      state: typeof state === 'string' ? state : '',
      cookie_nonce,
      person_pk: req.actor_mapped_pk,
    })
  } catch {
    clearNonceCookie(res)
    res.redirect('/custom-exports?gdrive=error')
    return
  }
  clearNonceCookie(res)
  res.redirect('/custom-exports?gdrive=connected')
}

export async function getGDrivePickerToken(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store')
  await jsonOperation(req, res, 'custom_export_gdrive_picker_token', {})
}

export async function createGDriveSheet(req: Request, res: Response) {
  const data = await callOperation('custom_export_gdrive_create_sheet', { pk: personPk(req), ...req.body })
  res.json(data)
}

export async function disconnectGDrive(req: Request, res: Response) {
  const data = await callOperation('custom_export_gdrive_disconnect', { pk: personPk(req) })
  res.json(data)
}