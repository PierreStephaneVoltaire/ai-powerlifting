import { StyleSheet, Text, TextInput, View } from 'react-native'
import { useThemeColors } from '@/theme/colors'

export interface TextFieldProps {
  label: string
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  testID?: string
  multiline?: boolean
  numberOfLines?: number
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'
  autoCorrect?: boolean
}

export function TextField({
  label,
  value,
  onValueChange,
  disabled = false,
  placeholder = '',
  testID,
  multiline = false,
  numberOfLines = 2,
  autoCapitalize,
  autoCorrect,
}: TextFieldProps) {
  const colors = useThemeColors()
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onValueChange}
        editable={!disabled}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        testID={testID}
        accessibilityLabel={label}
        multiline={multiline}
        numberOfLines={multiline ? numberOfLines : 1}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.textPrimary,
            borderColor: colors.borderSubtle,
            backgroundColor: disabled ? colors.bgElevated : colors.bgBase,
            opacity: disabled ? 0.6 : 1,
          },
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  group: {
    flex: 1,
    gap: 4,
    minWidth: 140,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  multiline: {
    minHeight: 72,
    paddingVertical: 10,
  },
})
