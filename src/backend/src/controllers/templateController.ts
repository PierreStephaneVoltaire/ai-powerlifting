import { randomUUID } from 'crypto'
import { Request, Response } from 'express'
import { callOperation } from '../utils/operations'
import { coachChat, templateConversation } from '../utils/agent'
import { AppError } from '../middleware/errorHandler'

function normalizeTemplateSk(sk: string): string {
  try {
    return decodeURIComponent(sk)
  } catch {
    return sk
  }
}

function templateActor(req: Request): Record<string, string> {
  if (req.readOnly || !req.user || !req.actor_mapped_pk) return {}
  return {
    actor_pk: req.actor_mapped_pk,
    author: req.user.username || req.actor_mapped_pk,
  }
}

export async function listTemplates(req: Request, res: Response) {
  const include_archived = req.query.includeArchived === 'true'
  try {
    const data = await callOperation('template_list', { include_archived, ...templateActor(req) })
    res.json(data)
  } catch (err: any) {
    throw new AppError(`List failed: ${err.message}`, 502)
  }
}

export async function getTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const data = await callOperation('template_get', { sk, ...templateActor(req) })
    res.json(data)
  } catch (err: any) {
    if (err.message?.includes('not found')) throw new AppError('Template not found', 404)
    throw new AppError(`Get failed: ${err.message}`, 502)
  }
}

export async function createTemplateFromBlock(req: Request, res: Response) {
  const { name, program_sk } = req.body
  try {
    const result = await callOperation('template_create_from_block', { name, program_sk, ...templateActor(req), pk: req.mapped_pk })
    res.status(201).json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Template creation failed: ${err.message}`, 502)
  }
}

export async function createBlankTemplate(req: Request, res: Response) {
  const { name, description, program_context, estimated_weeks, days_per_week } = req.body
  try {
    const result = await callOperation('template_create_blank', { name,
      description: description ?? '',
      program_context: program_context ?? '',
      estimated_weeks: estimated_weeks ?? 4,
      days_per_week: days_per_week ?? 3,
      ...templateActor(req),
      pk: req.mapped_pk,
    })
    res.status(201).json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Template creation failed: ${err.message}`, 502)
  }
}

export async function updateTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  const template = req.body || {}
  try {
    const result = await callOperation('template_update', { sk, template, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    if (err.message?.includes('not found')) throw new AppError('Template not found', 404)
    throw new AppError(`Update failed: ${err.message}`, 502)
  }
}

export async function copyTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  const { new_name } = req.body
  try {
    const result = await callOperation('template_copy', { sk, new_name, ...templateActor(req), pk: req.mapped_pk })
    res.status(201).json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Copy failed: ${err.message}`, 502)
  }
}

export async function deleteTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const result = await callOperation('template_delete', { sk, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Delete failed: ${err.message}`, 502)
  }
}

export async function archiveTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const result = await callOperation('template_archive', { sk, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Archive failed: ${err.message}`, 502)
  }
}

export async function unarchiveTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const result = await callOperation('template_unarchive', { sk, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Unarchive failed: ${err.message}`, 502)
  }
}

export async function evaluateTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const context = typeof req.body?.context === 'string' ? req.body.context.slice(0, 4000) : undefined
    const result = await callOperation('template_evaluate', { sk, ...templateActor(req), pk: req.mapped_pk, ...(context === undefined ? {} : { context }) }, false)
    if (result?.job_id) {
      res.status(202).json(result)
      return
    }
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Evaluation failed: ${err.message}`, 502)
  }
}

export async function applyTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  const { target, start_date, week_start_day, block_id, block_name } = req.body
  try {
    const result = await callOperation('template_apply', { sk, target, start_date, week_start_day, block_id, block_name, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Apply preview failed: ${err.message}`, 502)
  }
}

export async function confirmApplyTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  const { backfilled_maxes, start_date, week_start_day, target, block_id, block_name, operation_id } = req.body
  try {
    const result = await callOperation('template_apply_confirm', { sk,
      backfilled_maxes,
      start_date,
      week_start_day,
      target,
      block_id,
      block_name,
      operation_id,
      ...templateActor(req),
      pk: req.mapped_pk,
    })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Confirm apply failed: ${err.message}`, 502)
  }
}

export async function publishTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const result = await callOperation('template_publish', { sk, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Publish failed: ${err.message}`, 502)
  }
}

export async function unpublishTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  try {
    const result = await callOperation('template_unpublish', { sk, ...templateActor(req), pk: req.mapped_pk })
    res.json(result)
  } catch (err: any) {
    if (err instanceof AppError) throw err
    throw new AppError(`Unpublish failed: ${err.message}`, 502)
  }
}

export async function uploadTemplateImport(req: Request, res: Response) {
  if (!req.file) {
    throw new AppError('No file uploaded', 400)
  }
  if (!req.user || req.readOnly || !req.mapped_pk || !req.actor_mapped_pk) {
    throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  }
  const importInstructions = typeof req.body?.instructions === 'string' ? req.body.instructions.slice(0, 4000) : ''
  const result = await callOperation('import_parse_file', {
    base64_content: req.file.buffer.toString('base64'),
    filename: req.file.originalname,
    template_import: true,
    import_type: 'template',
    import_instructions: importInstructions,
    actor_pk: req.actor_mapped_pk,
    author: req.user.username || req.actor_mapped_pk,
    pk: req.mapped_pk,
  })
  res.json({
    job_id: result?.import_id || result?.template_sk || 'completed',
    status: 'succeeded',
    filename: req.file.originalname,
    ...(result && typeof result === 'object' ? result : {}),
  })
}

export async function getTemplateImport(req: Request, res: Response) {
  if (!req.user || req.readOnly || !req.mapped_pk || !req.actor_mapped_pk) {
    throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  }
  const record = await callOperation('import_get_pending', {
    import_id: req.params.jobId,
    pk: req.mapped_pk,
  })
  const status = record?.status === 'applied' ? 'succeeded' : record?.status === 'awaiting_review' ? 'succeeded' : (record?.status || 'succeeded')
  res.json({
    job_id: req.params.jobId,
    status,
    filename: record?.source_filename || record?.filename,
    ...(record && typeof record === 'object' ? record : {}),
  })
}

export async function applyTemplateImport(req: Request, res: Response) {
  if (!req.user || req.readOnly || !req.mapped_pk || !req.actor_mapped_pk) throw new AppError('Sign in required', 401, 'AUTH_REQUIRED')
  const record = await callOperation('import_get_pending', {
    import_id: req.params.jobId,
    pk: req.mapped_pk,
  })
  const importId = record?.import_id || record?.id || req.params.jobId
  const { merge_strategy, conflict_resolutions, start_date, glossary_overrides, confirmed_auto_adds } = req.body || {}
  const applied = await callOperation('import_apply', { import_id: importId, classification_override: 'template', author: req.user.username || req.mapped_pk, pk: req.mapped_pk, merge_strategy, conflict_resolutions, start_date, glossary_overrides, confirmed_auto_adds })
  res.json({ ...(record && typeof record === 'object' ? record : {}), ...applied, job_id: req.params.jobId, status: 'succeeded', filename: record?.source_filename || record?.filename, template_sk: applied?.target_sk || applied?.template_sk || applied?.sk })
}

const CHAT_ID = /^[A-Za-z0-9_-]{1,64}$/

function chatMessage(req: Request): string {
  const message = req.body?.message
  if (typeof message !== 'string' || !message.trim()) throw new AppError('message is required', 422, 'VALIDATION')
  return message
}

export async function chatTemplate(req: Request, res: Response) {
  const sk = normalizeTemplateSk(req.params.sk)
  const message = chatMessage(req)
  const conversation = templateConversation(req.mapped_pk || '', req.actor_mapped_pk || '', sk)
  try {
    const reply = await coachChat(conversation, message, { surface: 'template-phase', template_sk: sk })
    res.json({ conversation_id: conversation, reply })
  } catch (err: any) {
    throw new AppError(`Template chat failed: ${err.message}`, 502)
  }
}

export async function chatTemplates(req: Request, res: Response) {
  const message = chatMessage(req)
  const chatId = req.body?.chat_id === undefined ? randomUUID() : String(req.body.chat_id)
  if (!CHAT_ID.test(chatId)) throw new AppError('chat_id must be 1-64 letters, digits, - or _', 422, 'VALIDATION')
  const conversation = templateConversation(req.mapped_pk || '', req.actor_mapped_pk || '', undefined, chatId)
  try {
    const reply = await coachChat(conversation, message)
    res.json({ chat_id: chatId, conversation_id: conversation, reply })
  } catch (err: any) {
    throw new AppError(`Template chat failed: ${err.message}`, 502)
  }
}

export async function resetTemplateChat(req: Request, _res: Response) {
  normalizeTemplateSk(req.params.sk)
  throw new AppError('Assistant conversations are durable and cannot be reset', 410, 'GONE')
}
