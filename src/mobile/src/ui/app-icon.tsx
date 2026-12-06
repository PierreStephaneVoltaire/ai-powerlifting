import { SymbolView, type AndroidSymbol, type SFSymbol, type SymbolWeight } from 'expo-symbols'
import type { ColorValue } from 'react-native'

export interface AppIconProps {
  ios: SFSymbol
  android: AndroidSymbol
  size?: number
  color?: ColorValue
  weight?: SymbolWeight
}

export function AppIcon({ ios, android, size = 16, color, weight }: AppIconProps) {
  return (
    <SymbolView
      name={{ ios, android, web: android }}
      tintColor={color}
      size={size}
      resizeMode='scaleAspectFit'
      weight={weight}
    />
  )
}
