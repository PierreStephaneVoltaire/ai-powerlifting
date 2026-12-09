export function trendPoints<T extends { weekNumber: number }>(rows: T[], value: (row: T) => number | null, convert: (value: number) => number): { x: string; y: number }[] {
  return [...rows].sort((a, b) => a.weekNumber - b.weekNumber).flatMap(row => {
    const next = value(row)
    return next == null || !Number.isFinite(next) ? [] : [{ x: `W${row.weekNumber}`, y: convert(next) }]
  })
}
