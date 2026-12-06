import type { Program, TrainingBlock, WeekStartDay } from '@powerlifting/types'

const DAY_INDEX: Record<WeekStartDay, number> = {
  Monday: 0,
  Tuesday: 1,
  Wednesday: 2,
  Thursday: 3,
  Friday: 4,
  Saturday: 5,
  Sunday: 6,
}

const WEEK_START_DAYS: WeekStartDay[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function parseIsoDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1)
}

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function addDaysIso(dateStr: string, days: number): string {
  return formatIsoDate(addDays(parseIsoDate(dateStr), days))
}

export function isValidIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseIsoDate(value).getTime())
}

export function dayName(dateStr: string): string {
  return DAY_NAMES[parseIsoDate(dateStr).getDay()] ?? ''
}

export function isoToday(): string {
  const now = new Date()
  return formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()))
}

export function weekStartDayName(value: unknown): WeekStartDay {
  return typeof value === 'string' && (WEEK_START_DAYS as string[]).includes(value)
    ? (value as WeekStartDay)
    : 'Monday'
}

export function weekStartDays(): WeekStartDay[] {
  return WEEK_START_DAYS
}

export function blockIdOf(block: TrainingBlock): string {
  return String(block.id ?? block.block_id ?? '')
}

export function activeBlockId(program: Program | null | undefined): string | null {
  const meta = program?.meta
  if (meta?.current_block_id) return meta.current_block_id
  const active = meta?.blocks?.find(candidate => candidate.status === 'active')
  const id = active ? blockIdOf(active) : ''
  return id && id !== 'current' ? id : null
}

export function weekStartForBlock(program: Program | null | undefined, block = 'current'): WeekStartDay {
  const blockValue = block || 'current'
  const blockId = blockValue === 'current' ? activeBlockId(program) ?? 'current' : blockValue
  const record = program?.meta?.blocks?.find(
    candidate => blockIdOf(candidate) === blockId,
  )
  return weekStartDayName(record?.week_start_day)
}

export function programWeekStartDate(
  programStart: string | undefined,
  week: number,
  weekStartDay: WeekStartDay,
): string {
  const start = programStart || isoToday()
  const parsed = parseIsoDate(start)
  const currentIndex = (parsed.getDay() + 6) % 7
  const offset = (currentIndex - DAY_INDEX[weekStartDay] + 7) % 7
  const anchor = addDays(parsed, -offset)
  return formatIsoDate(addDays(anchor, (Math.max(1, week) - 1) * 7))
}

export function trainingWeekForDate(
  dateStr: string,
  programStart: string | undefined,
  weekStartDay: WeekStartDay,
): number {
  const start = programStart || isoToday()
  const parsed = parseIsoDate(start)
  const currentIndex = (parsed.getDay() + 6) % 7
  const offset = (currentIndex - DAY_INDEX[weekStartDay] + 7) % 7
  const anchor = addDays(parsed, -offset)
  const days = Math.round((parseIsoDate(dateStr).getTime() - anchor.getTime()) / 86_400_000)
  return Math.max(1, Math.floor(days / 7) + 1)
}

export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDaysIso(weekStart, index))
}

export function phaseColor(phase: { name: string; block?: string }, all: { name: string; block?: string }[]): string {
  const palette = ['#94a3b8', '#3b82f6', '#f97316', '#ef4444', '#14b8a6', '#a855f7', '#22c55e', '#eab308']
  const block = phase.block ?? 'current'
  const sameBlock = all.filter(candidate => (candidate.block ?? 'current') === block)
  const index = sameBlock.findIndex(candidate => candidate.name === phase.name)
  return palette[index >= 0 ? index % palette.length : 0]
}
