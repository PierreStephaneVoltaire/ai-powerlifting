import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native'
import { useThemeColors } from '@/theme/colors'

export interface ActionButtonProps {
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'destructive'
  disabled?: boolean
  loading?: boolean
  testID?: string
}

export function ActionButton({
  label,
  onPress,
  variant = 'secondary',
  disabled = false,
  loading = false,
  testID,
}: ActionButtonProps) {
  const colors = useThemeColors()
  const background =
    variant === 'primary'
      ? colors.accent
      : variant === 'destructive'
        ? colors.destructive
        : colors.bgElevated
  const foreground = variant === 'secondary' ? colors.accent : colors.onAccent
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          borderColor: variant === 'secondary' ? colors.borderSubtle : background,
          opacity: disabled || loading ? 0.6 : pressed ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} size="small" />
      ) : (
        <Text style={[styles.text, { color: foreground }]}>{label}</Text>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  text: {
    fontSize: 14,
    fontWeight: '700',
  },
})
