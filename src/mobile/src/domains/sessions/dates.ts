import type { WeekStartDay } from '@powerlifting/types'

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

export function programWeekAnchor(programStart: string | undefined, weekStartDay: WeekStartDay): string {
  const start = programStart || formatIsoDate(new Date())
  const parsed = parseIsoDate(start)
  const currentIndex = (parsed.getDay() + 6) % 7
  const offset = (currentIndex - DAY_INDEX[weekStartDay] + 7) % 7
  return formatIsoDate(addDays(parsed, -offset))
}

export function programWeekStartDate(
  programStart: string | undefined,
  week: number,
  weekStartDay: WeekStartDay,
): string {
  const anchor = programWeekAnchor(programStart, weekStartDay)
  return formatIsoDate(addDays(parseIsoDate(anchor), (Math.max(1, week) - 1) * 7))
}

export function trainingWeekForDate(
  dateStr: string,
  programStart: string | undefined,
  weekStartDay: WeekStartDay,
): number {
  const anchor = programWeekAnchor(programStart, weekStartDay)
  const days = Math.round((parseIsoDate(dateStr).getTime() - parseIsoDate(anchor).getTime()) / 86_400_000)
  return Math.max(1, Math.floor(days / 7) + 1)
}

export function trainingWeekStartForDate(
  dateStr: string,
  programStart: string | undefined,
  weekStartDay: WeekStartDay,
): string {
  const week = trainingWeekForDate(dateStr, programStart, weekStartDay)
  return programWeekStartDate(programStart, week, weekStartDay)
}
