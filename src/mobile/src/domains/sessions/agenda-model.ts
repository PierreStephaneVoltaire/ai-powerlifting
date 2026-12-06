import {
  parseIsoDate,
  programWeekAnchor,
  programWeekStartDate,
  trainingWeekForDate,
  weekStartDayName,
} from './dates'

export { dayName, parseIsoDate, weekStartDayName } from './dates'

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
