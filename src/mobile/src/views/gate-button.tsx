import { Pressable, StyleSheet, Text } from 'react-native'
import { useThemeColors } from '@/theme/colors'

export interface GateButtonProps {
  label: string
  onPress: () => void
  prominent?: boolean
  testID?: string
}

export function GateButton({ label, onPress, prominent = false, testID }: GateButtonProps) {
  const colors = useThemeColors()

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        prominent
          ? { backgroundColor: colors.accent }
          : {
              backgroundColor: colors.bgSurface,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.borderSubtle,
            },
        pressed ? { opacity: 0.7 } : null,
      ]}
    >
      <Text
        numberOfLines={2}
        style={[styles.label, prominent ? { color: colors.onAccent } : { color: colors.accent }]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
})