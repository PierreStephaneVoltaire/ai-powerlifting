import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { parseWeightInput } from './units'

export interface NumberFieldProps {
  label: string
  value: number | null
  onValueChange: (value: number | null) => void
  disabled?: boolean
  placeholder?: string
  testID?: string
  multiline?: boolean
  resetKey?: string | number | null
}

export function NumberField({
  label,
  value,
  onValueChange,
  disabled = false,
  placeholder = '',
  testID,
  resetKey,
}: NumberFieldProps) {
  const colors = useThemeColors()
  const [text, setText] = useState(() => (value != null ? String(value) : ''))
  const [lastResetKey, setLastResetKey] = useState(resetKey)
  const [lastValue, setLastValue] = useState(value)

  if (resetKey !== lastResetKey || value !== lastValue) {
    setLastResetKey(resetKey)
    setLastValue(value)
    setText(value != null ? String(value) : '')
  }

  const handleChange = (next: string) => {
    setText(next)
    const parsed = parseWeightInput(next)
    onValueChange(parsed)
  }

  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <TextInput
        value={text}
        onChangeText={handleChange}
        editable={!disabled}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        testID={testID}
        accessibilityLabel={label}
        style={[
          styles.input,
          {
            color: colors.textPrimary,
            borderColor: colors.borderSubtle,
            backgroundColor: disabled ? colors.bgElevated : colors.bgBase,
            opacity: disabled ? 0.6 : 1,
          },
          tabularNums,
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  group: {
    flex: 1,
    gap: 4,
    minWidth: 120,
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
})
