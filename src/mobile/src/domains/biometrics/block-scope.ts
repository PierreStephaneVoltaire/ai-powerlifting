import type { BlockNote, Program } from '@powerlifting/types'

type BlockScoped = {
  block_id?: string | null
  block?: string | null
  date?: string | null
  start_date?: string | null
  meet_date?: string | null
  competition_date?: string | null
  entry_date?: string | null
}

type BlockMetadata = {
  id?: string | null
  block_id?: string | null
  start_date?: string | null
  status?: string | null
  completed_at?: string | null
}

function blockId(block: BlockMetadata): string {
  return String(block.id || block.block_id || '')
}

function blocks(program: Program | null | undefined): BlockMetadata[] {
  const values = (program?.meta?.blocks ?? []) as BlockMetadata[]
  return values
    .filter((block) => block && blockId(block))
    .sort((a, b) => `${a.start_date || ''}|${blockId(a)}`.localeCompare(`${b.start_date || ''}|${blockId(b)}`))
}

export function currentBlockId(program: Program | null | undefined): string {
  const configured = String(program?.meta?.current_block_id || '')
  if (configured && configured !== 'current') return configured
  const active = blocks(program).filter((block) => block.status === 'active')
  return blockId(active.at(-1) || {}) || configured || 'current'
}

function recordDate(record: BlockScoped): string | null {
  for (const field of ['date', 'start_date', 'meet_date', 'competition_date', 'entry_date'] as const) {
    const value = record[field]
    if (value) return String(value).slice(0, 10)
  }
  return null
}

function mostRecentCompleted(program: Program | null | undefined): string | null {
  const completed = blocks(program).filter((block) => block.status === 'completed')
  completed.sort((a, b) => `${a.completed_at || ''}|${a.start_date || ''}`.localeCompare(`${b.completed_at || ''}|${b.start_date || ''}`))
  return completed.length ? blockId(completed.at(-1)!) : null
}

function blockForDate(value: string, program: Program | null | undefined): string {
  const dated = blocks(program).filter((block) => block.start_date)
  const active = currentBlockId(program)
  if (!dated.length) return active
  const activeStart = dated.find((block) => blockId(block) === active)?.start_date
  if (activeStart && value >= activeStart.slice(0, 10)) return active
  if (value < dated[0].start_date!.slice(0, 10)) return blockId(dated[0])
  for (let index = 0; index < dated.length; index += 1) {
    const block = dated[index]
    const start = block.start_date!.slice(0, 10)
    const next = dated[index + 1]?.start_date?.slice(0, 10)
    if (value >= start && (!next || value < next)) return blockId(block)
  }
  return blockId(dated.at(-1)!)
}

export function recordBlock(record: BlockScoped, field: string, program: Program | null | undefined): string {
  const active = currentBlockId(program)
  const date = recordDate(record)
  if (date && blocks(program).length) return blockForDate(date, program)
  const stamped = record.block_id || record.block
  if (stamped) return stamped === 'current' ? active : stamped
  if (field === 'supplement_phases' || field === 'supplements') return mostRecentCompleted(program) || active
  return active
}

export function recordsInBlock<T extends BlockScoped>(
  records: T[] | null | undefined,
  program: Program | null | undefined,
  blockId = 'current',
  field = '',
): T[] {
  const target = blockId === 'current' ? currentBlockId(program) : blockId
  return (records ?? []).filter((record) => recordBlock(record, field, program) === target)
}

export function blockName(program: Program | null | undefined, id: string): string {
  const record = (program?.meta?.blocks ?? []).find((block) => blockId(block) === id)
  return record?.name || id
}

export function blockWeekNumbers(program: Program | null | undefined, block: string): number[] {
  const weeks = new Set<number>()
  const active = currentBlockId(program)
  const isActive = block === 'current' || block === active
  for (const session of program?.sessions ?? []) {
    const sBlock = session.block ?? 'current'
    if (isActive ? (sBlock !== 'current' && sBlock !== active) : sBlock !== block) continue
    if (Number.isFinite(session.week_number)) weeks.add(session.week_number)
  }
  return Array.from(weeks).sort((a, b) => a - b)
}

function normalizeDate(note: Partial<BlockNote>, fallbackDate: string): string {
  const dated = typeof note.date === 'string' ? note.date.trim() : ''
  if (dated) return dated
  const updatedAt = typeof note.updated_at === 'string' ? note.updated_at.slice(0, 10) : ''
  return updatedAt || fallbackDate
}

export function normalizeBlockNotes(rawNotes: BlockNote[] | undefined, program: Program | null | undefined): BlockNote[] {
  const fallbackDate = program?.meta?.program_start || new Date().toISOString().split('T')[0]
  const byDate = new Map<string, BlockNote>()

  for (const raw of rawNotes ?? []) {
    const date = normalizeDate(raw, fallbackDate)
    const updatedAt = raw.updated_at || new Date().toISOString()
    const notes = (raw.notes || '').trim()
    const existing = byDate.get(date)

    if (!existing) {
      byDate.set(date, { ...raw, date, notes, updated_at: updatedAt })
      continue
    }

    byDate.set(date, {
      ...existing,
      notes: [existing.notes, notes].filter(Boolean).join('\n\n'),
      updated_at: existing.updated_at > updatedAt ? existing.updated_at : updatedAt,
    })
  }

  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date))
}
