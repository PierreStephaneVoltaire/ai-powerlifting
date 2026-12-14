export type NativeChartType = 'line' | 'area' | 'bar' | 'pie' | 'point'

export interface NativeChartPoint {
  x: string | number
  y: number
  color?: string
}

export interface NativeChartReferenceLine {
  value: number
  color?: string
  dashed?: boolean
  label?: string
}

export interface NativeChartSeries {
  points: NativeChartPoint[]
  color: string
  label?: string
}

export interface NativeChartProps {
  type?: NativeChartType
  data: NativeChartPoint[]
  series?: NativeChartSeries[]
  referenceLines?: NativeChartReferenceLine[]
  height?: number
  color?: string
  title?: string
  testID?: string
  showLegend?: boolean
  showGrid?: boolean
  innerRadius?: number
  pointStyle?: 'circle' | 'square' | 'diamond'
}

export function normalizeChartSeries(data: NativeChartPoint[]): NativeChartPoint[] {
  return data.filter((point) => Number.isFinite(point.y))
}

export function bandColorForSets(setsPerWeek: number): string {
  if (setsPerWeek <= 0) return '#94a3b8'
  if (setsPerWeek < 4) return '#facc15'
  if (setsPerWeek < 8) return '#f97316'
  if (setsPerWeek < 12) return '#dc2626'
  return '#7f1d1d'
}
