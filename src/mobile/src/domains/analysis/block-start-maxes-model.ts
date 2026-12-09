export function parseStartMaxes(values: string[]): (number | null)[] | null {
  const parsed = values.map(value => value.trim() ? Number(value.replace(',', '.')) : null)
  return parsed.some(value => value !== null && (!Number.isFinite(value) || value < 0)) ? null : parsed
}
