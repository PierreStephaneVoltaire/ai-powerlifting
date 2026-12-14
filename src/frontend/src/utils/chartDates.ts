export function formatChartDate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '--'
  const raw = String(value).slice(0, 10)
  const parsed = new Date(`${raw}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return raw
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
