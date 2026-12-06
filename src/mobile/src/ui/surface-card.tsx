import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useThemeColors } from '@/theme/colors'

export interface SurfaceCardProps {
  style?: StyleProp<ViewStyle>
  elevated?: boolean
  testID?: string
  children?: React.ReactNode
}

export function SurfaceCard({ style, elevated = false, testID, children }: SurfaceCardProps) {
  const colors = useThemeColors()
  return (
    <View
      testID={testID}
      style={StyleSheet.flatten([
        {
          backgroundColor: elevated ? colors.bgElevated : colors.bgSurface,
          borderRadius: 16,
          borderCurve: 'continuous',
          padding: 16,
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.08)',
        },
        style,
      ])}
    >
      {children}
    </View>
  )
}
