import { useMemo } from 'react'
import { useThemeColors } from './colors'

export function useStackScreenOptions() {
  const colors = useThemeColors()
  return useMemo(
    () => ({
      headerShown: true,
      headerTransparent: false,
      headerLargeTitleEnabled: false,
      headerShadowVisible: false,
      headerStyle: { backgroundColor: colors.bgBase },
      headerTintColor: colors.accent,
      headerTitleStyle: { color: colors.textPrimary, fontWeight: '700' as const },
      headerBackButtonDisplayMode: 'minimal' as const,
      contentStyle: { backgroundColor: colors.bgBase },
    }),
    [colors.accent, colors.bgBase, colors.textPrimary],
  )
}
