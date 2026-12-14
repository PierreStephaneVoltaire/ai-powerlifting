import { Color } from 'expo-router'
import { Platform, useColorScheme, type ColorValue, type TextStyle } from 'react-native'

function system(ios: ColorValue, android: ColorValue, fallback: string): ColorValue {
  return Platform.select({ ios, android, default: fallback }) as ColorValue
}

export const systemColors = {
  label: system(Color.ios.label, Color.android.dynamic.onSurface, '#111827'),
  secondaryLabel: system(Color.ios.secondaryLabel, Color.android.dynamic.onSurfaceVariant, '#526071'),
  tertiaryLabel: system(Color.ios.tertiaryLabel, Color.android.dynamic.outline, '#94a3b8'),
  background: system(Color.ios.systemGroupedBackground, Color.android.dynamic.surface, '#f6f8fb'),
  surface: system(Color.ios.secondarySystemGroupedBackground, Color.android.dynamic.surfaceContainerLow, '#ffffff'),
  elevated: system(Color.ios.tertiarySystemGroupedBackground, Color.android.dynamic.surfaceContainerHigh, '#f1f5f9'),
  separator: system(Color.ios.separator, Color.android.dynamic.outlineVariant, '#e2e8f0'),
  accent: system(Color.ios.systemBlue, Color.android.dynamic.primary, '#3b82f6'),
  destructive: system(Color.ios.systemRed, Color.android.dynamic.error, '#ef4444'),
}

export interface ThemeColors {
  bgBase: string
  bgSurface: string
  bgElevated: string
  borderSubtle: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  accent: string
  accentBlueDim: string
  destructive: string
  onAccent: string
  statusCompleted: string
  statusCompletedDim: string
  statusFailed: string
  statusFailedDim: string
  statusSkipped: string
  statusSkippedDim: string
  liftSquat: string
  liftBench: string
  liftDeadlift: string
  fatigueLow: string
  fatigueMid: string
  fatigueHigh: string
}

export const accentBlue = '#3b82f6'
export const liftSquat = '#6366f1'
export const liftBench = '#3b82f6'
export const liftDeadlift = '#f97316'
export const fatigueLow = '#22c55e'
export const fatigueMid = '#f59e0b'
export const fatigueHigh = '#ef4444'

export const LIFT_COLORS = {
  squat: liftSquat,
  bench: liftBench,
  deadlift: liftDeadlift,
} as const

export interface SemanticStatusPalette {
  bg: string
  text: string
  border: string
}

export const lightStatusPalettes: Record<'info' | 'success' | 'warning' | 'danger', SemanticStatusPalette> = {
  info: { bg: '#dbeafe', text: '#1d4ed8', border: '#93c5fd' },
  success: { bg: '#dcfce7', text: '#15803d', border: '#86efac' },
  warning: { bg: '#fef3c7', text: '#b45309', border: '#fcd34d' },
  danger: { bg: '#fee2e2', text: '#b91c1c', border: '#fca5a5' },
}

export const darkStatusPalettes: Record<'info' | 'success' | 'warning' | 'danger', SemanticStatusPalette> = {
  info: { bg: '#10213d', text: '#93c5fd', border: '#1d4ed8' },
  success: { bg: '#102717', text: '#86efac', border: '#166534' },
  warning: { bg: '#2d2110', text: '#fcd34d', border: '#92400e' },
  danger: { bg: '#331316', text: '#fca5a5', border: '#991b1b' },
}

export const lightColors: ThemeColors = {
  bgBase: '#f6f8fb',
  bgSurface: '#ffffff',
  bgElevated: '#f1f5f9',
  borderSubtle: '#e2e8f0',
  textPrimary: '#111827',
  textSecondary: '#526071',
  textMuted: '#94a3b8',
  accent: '#208AEF',
  accentBlueDim: '#dbeafe',
  destructive: '#ef4444',
  onAccent: '#ffffff',
  statusCompleted: '#15803d',
  statusCompletedDim: '#dcfce7',
  statusFailed: '#b91c1c',
  statusFailedDim: '#fee2e2',
  statusSkipped: '#a16207',
  statusSkippedDim: '#fef9c3',
  liftSquat,
  liftBench,
  liftDeadlift,
  fatigueLow,
  fatigueMid,
  fatigueHigh,
}

export const darkColors: ThemeColors = {
  bgBase: '#090b10',
  bgSurface: '#111318',
  bgElevated: '#181b24',
  borderSubtle: '#1f2335',
  textPrimary: '#e2e6f0',
  textSecondary: '#8891aa',
  textMuted: '#4a5068',
  accent: '#208AEF',
  accentBlueDim: '#1e3a5f',
  destructive: '#ef4444',
  onAccent: '#ffffff',
  statusCompleted: '#4ade80',
  statusCompletedDim: '#14351f',
  statusFailed: '#f87171',
  statusFailedDim: '#3b1416',
  statusSkipped: '#facc15',
  statusSkippedDim: '#3a2f0b',
  liftSquat,
  liftBench,
  liftDeadlift,
  fatigueLow,
  fatigueMid,
  fatigueHigh,
}

export function useThemeColors(): ThemeColors {
  return useColorScheme() === 'dark' ? darkColors : lightColors
}

export function useSystemColors(): typeof systemColors {
  useColorScheme()
  return systemColors
}

export function useStatusPalettes(): Record<'info' | 'success' | 'warning' | 'danger', SemanticStatusPalette> {
  return useColorScheme() === 'dark' ? darkStatusPalettes : lightStatusPalettes
}

export const tabularNums: TextStyle = {
  fontVariant: ['tabular-nums'],
}
