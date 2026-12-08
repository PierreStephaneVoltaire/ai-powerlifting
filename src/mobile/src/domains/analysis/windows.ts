import type { Program, Session, WeekStartDay } from '@powerlifting/types'
import type { StringKey } from '@/i18n/strings'
import type { AnalysisWindow, AnalysisWindowKey } from './types'

function parseIsoDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1)
}

function formatIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function programWeekAnchor(programStart: string | undefined, weekStartDay: WeekStartDay): string {
  const start = programStart || formatIsoDate(new Date())
  const parsed = parseIsoDate(start)
  const currentIndex = (parsed.getDay() + 6) % 7
  const offset = (currentIndex - DAY_INDEX[weekStartDay] + 7) % 7
  return formatIsoDate(addDays(parsed, -offset))
}

function programWeekStartDate(programStart: string | undefined, week: number, weekStartDay: WeekStartDay): string {
  const anchor = programWeekAnchor(programStart, weekStartDay)
  return formatIsoDate(addDays(parseIsoDate(anchor), (Math.max(1, week) - 1) * 7))
}

function trainingWeekForDate(dateStr: string, programStart: string | undefined, weekStartDay: WeekStartDay): number {
  const anchor = programWeekAnchor(programStart, weekStartDay)
  const days = Math.round((parseIsoDate(dateStr).getTime() - parseIsoDate(anchor).getTime()) / 86_400_000)
  return Math.max(1, Math.floor(days / 7) + 1)
}

export type AnalysisWeeksMode = number | 'current' | 'block'

const DAY_INDEX: Record<WeekStartDay, number> = {
  Monday: 0,
  Tuesday: 1,
  Wednesday: 2,
  Thursday: 3,
  Friday: 4,
  Saturday: 5,
  Sunday: 6,
}

export const WEEK_MODE_OPTIONS: { mode: AnalysisWeeksMode; labelKey: StringKey }[] = [
  { mode: 'current', labelKey: 'analysis.windowCurrent' },
  { mode: 1, labelKey: 'analysis.windowPrevious1' },
  { mode: 2, labelKey: 'analysis.windowPrevious2' },
  { mode: 4, labelKey: 'analysis.windowPrevious4' },
  { mode: 8, labelKey: 'analysis.windowPrevious8' },
  { mode: 'block', labelKey: 'analysis.windowBlock' },
]

function isWeekStartDay(value: unknown): value is WeekStartDay {
  return typeof value === 'string' && value in DAY_INDEX
}

export function activeBlockId(program: Program | null | undefined): string | null {
  const meta = program?.meta
  if (meta?.current_block_id) return meta.current_block_id
  const active = meta?.blocks?.find((candidate) => candidate.status === 'active')
  const id = String(active?.id ?? active?.block_id ?? '')
  return id && id !== 'current' ? id : null
}

export function weekStartForBlock(program: Program | null | undefined, block = 'current'): WeekStartDay {
  const blockValue = block || 'current'
  const blockId = blockValue === 'current' ? activeBlockId(program) ?? 'current' : blockValue
  const blockRecord = program?.meta?.blocks?.find(
    (candidate) => String(candidate.id ?? candidate.block_id ?? '') === blockId,
  )
  return isWeekStartDay(blockRecord?.week_start_day) ? blockRecord.week_start_day : 'Monday'
}

export function parseWeekNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

export function programWeekEndDate(
  programStart: string | undefined,
  week: number,
  weekStartDay: WeekStartDay,
): string {
  return formatIsoDate(addDays(parseIsoDate(programWeekStartDate(programStart, week, weekStartDay)), 6))
}

export function resolveTrainingWeekForDate(
  dateStr: string,
  programStart: string | undefined,
  weekStartDay: WeekStartDay,
  sessions: Session[] = [],
  block = 'current',
): number {
  const calculatedWeek = trainingWeekForDate(dateStr, programStart, weekStartDay)
  const calculatedStart = programWeekStartDate(programStart, calculatedWeek, weekStartDay)
  const calculatedEnd = formatIsoDate(addDays(parseIsoDate(calculatedStart), 6))
  const dueWeekNumbers = sessions
    .filter((session) => (session.block ?? 'current') === block)
    .filter((session) => session.date >= calculatedStart && session.date <= calculatedEnd && session.date <= dateStr)
    .map((session) => parseWeekNumber(session.week_number))
    .filter((week): week is number => week !== null)
  return dueWeekNumbers.length ? Math.max(...dueWeekNumbers) : calculatedWeek
}

export interface ResolvedAnalysisWindow extends AnalysisWindow {
  label: string
}

export function analysisKeyForMode(mode: AnalysisWeeksMode): AnalysisWindowKey {
  if (mode === 'current') return 'current'
  if (mode === 'block') return 'block'
  return `previous_${mode}` as AnalysisWindowKey
}

export function buildAnalysisWindow(
  mode: AnalysisWeeksMode,
  sessions: Session[] = [],
  programStart?: string | null,
  weekStartDay: WeekStartDay = 'Monday',
  asOfDate = formatIsoDate(new Date()),
): ResolvedAnalysisWindow {
  const currentWeek = resolveTrainingWeekForDate(
    asOfDate,
    programStart ?? sessions[0]?.date ?? asOfDate,
    weekStartDay,
    sessions,
    'current',
  )
  let weekStart: number
  let weekEnd: number

  if (mode === 'current') {
    weekStart = currentWeek
    weekEnd = currentWeek
  } else if (mode === 'block') {
    weekStart = 1
    weekEnd = currentWeek
  } else {
    const weeks = Math.max(1, mode)
    weekEnd = currentWeek
    weekStart = Math.max(1, currentWeek - weeks)
  }

  const calendarStart = programWeekStartDate(programStart ?? sessions[0]?.date ?? asOfDate, weekStart, weekStartDay)
  const calendarEnd = programWeekEndDate(programStart ?? sessions[0]?.date ?? asOfDate, weekEnd, weekStartDay)
  const labelledDates = sessions
    .filter((session) => (session.block ?? 'current') === 'current' && session.date <= asOfDate)
    .filter((session) => {
      const week = parseWeekNumber(session.week_number)
      return week !== null && week >= weekStart && week <= weekEnd
    })
    .map((session) => session.date)
    .sort()
  const start = labelledDates.length && labelledDates[0] < calendarStart ? labelledDates[0] : calendarStart
  const rawEnd = labelledDates.length && labelledDates[labelledDates.length - 1] > calendarEnd
    ? labelledDates[labelledDates.length - 1]
    : calendarEnd
  const end = rawEnd > asOfDate ? asOfDate : rawEnd
  const boundedStart = programStart && start < programStart ? programStart : start

  const key = analysisKeyForMode(mode)
  const label = key === 'current'
    ? 'Current Week'
    : key === 'block'
      ? 'Full Block'
      : `Previous ${mode} Week${mode === 1 ? '' : 's'}`

  return {
    key,
    label,
    start: boundedStart > end ? end : boundedStart,
    end,
    weekStart,
    weekEnd,
    weeks: Math.max(1, weekEnd - weekStart + 1),
    currentWeek,
  }
}

export function trainingWeekStartForDate(date: string, programStart: string | undefined, weekStartDay: WeekStartDay): string {
  return programWeekStartDate(programStart, trainingWeekForDate(date, programStart, weekStartDay), weekStartDay)
}
