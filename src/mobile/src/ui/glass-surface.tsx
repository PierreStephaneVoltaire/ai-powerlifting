import { useEffect, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useThemeColors } from '@/theme/colors'

export type GlassSurfaceVariant = 'clear' | 'regular'

export interface GlassSurfaceProps {
  variant?: GlassSurfaceVariant
  interactive?: boolean
  tintColor?: string
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}

export function canUseLiquidGlass(): boolean {
  if (Platform.OS !== 'ios') return false
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable()
  } catch {
    return false
  }
}

export function GlassSurface({
  variant = 'regular',
  interactive = false,
  tintColor,
  style,
  children,
}: GlassSurfaceProps) {
  const colors = useThemeColors()
  const [reduceTransparency, setReduceTransparency] = useState(false)
  const [glassUsable] = useState(canUseLiquidGlass)

  useEffect(() => {
    if (!glassUsable || typeof AccessibilityInfo.isReduceTransparencyEnabled !== 'function') return
    let active = true
    void AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (active) setReduceTransparency(enabled)
    })
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (enabled) => {
      if (active) setReduceTransparency(enabled)
    })
    return () => {
      active = false
      subscription.remove()
    }
  }, [glassUsable])

  if (glassUsable && !reduceTransparency) {
    return (
      <GlassView
        glassEffectStyle={variant}
        isInteractive={interactive}
        tintColor={tintColor}
        style={StyleSheet.flatten([{ borderCurve: 'continuous' }, style]) ?? undefined}
      >
        {children}
      </GlassView>
    )
  }

  const fallbackBackground = variant === 'clear' ? colors.bgElevated : colors.bgSurface
  return (
    <View
      style={StyleSheet.flatten([
        { backgroundColor: fallbackBackground, boxShadow: '0 1px 3px rgba(0, 0, 0, 0.08)', borderCurve: 'continuous' },
        style,
      ])}
    >
      {children}
    </View>
  )
}
