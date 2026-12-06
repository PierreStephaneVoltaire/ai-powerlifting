import type { Program, Session } from '@powerlifting/types'
import {
  parseIsoDate,
  programWeekAnchor,
  programWeekStartDate,
  trainingWeekForDate,
  weekStartDayName,
} from './dates'

export { dayName, parseIsoDate, weekStartDayName } from './dates'

export function availableBlocks(program: Program | null): string[] {
  if (!program) return ['current']
  const blocks = new Set<string>()
  for (const session of program.sessions) blocks.add(session.block ?? 'current')
  return Array.from(blocks).sort()
}

export function blockSessions(program: Program | null, block: string): Session[] {
  if (!program) return []
  return program.sessions
    .filter(session => (session.block ?? 'current') === block)
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function groupSessionsByWeek(sessions: Session[]): Map<number, Session[]> {
  const groups = new Map<number, Session[]>()
  for (const session of sessions) {
    const week = session.week_number
    if (!groups.has(week)) groups.set(week, [])
    groups.get(week)!.push(session)
  }
  for (const [, weekSessions] of groups) {
    weekSessions.sort((a, b) => a.date.localeCompare(b.date))
  }
  return groups
}

export function findClosestSessionToToday(sessions: Session[]): Session | null {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  let closest: { session: Session; distanceMs: number } | null = null
  for (const session of sessions) {
    const sessionDate = parseIsoDate(session.date)
    sessionDate.setHours(0, 0, 0, 0)
    const distanceMs = Math.abs(sessionDate.getTime() - today.getTime())
    if (!closest || distanceMs < closest.distanceMs) closest = { session, distanceMs }
  }
  return closest?.session ?? null
}

export function monthGridDates(monthStart: string, weekStartDay: ReturnType<typeof weekStartDayName>): string[] {
  const start = parseIsoDate(monthStart)
  const gridStartIndex = (start.getDay() + 6) % 7
  const offset = (gridStartIndex - (['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].indexOf(weekStartDay) + 7) % 7 + 7) % 7
  const gridStart = new Date(start)
  gridStart.setDate(gridStart.getDate() - offset)
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart)
    day.setDate(day.getDate() + index)
    const year = day.getFullYear()
    const month = String(day.getMonth() + 1).padStart(2, '0')
    const date = String(day.getDate()).padStart(2, '0')
    return `${year}-${month}-${date}`
  })
}

export function monthStartOf(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`
}

export function programWeekStartForAgenda(
  dateStr: string,
  programStart: string | undefined,
  weekStartDay: ReturnType<typeof weekStartDayName>,
): string {
  const week = trainingWeekForDate(dateStr, programStart, weekStartDay)
  return programWeekStartDate(programStart, week, weekStartDay)
}

export function agendaWeekLabel(weekStart: string): string {
  const date = parseIsoDate(weekStart)
  return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

export { programWeekAnchor }
