import { useColorScheme, type TextStyle } from 'react-native'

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
}

export function useThemeColors(): ThemeColors {
  return useColorScheme() === 'dark' ? darkColors : lightColors
}

export const tabularNums: TextStyle = {
  fontVariant: ['tabular-nums'],
}