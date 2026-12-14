import { useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { DateTimePicker } from '@expo/ui/community/datetime-picker'

function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

interface DateFieldProps {
  value: Date
  onValueChange: (date: Date) => void
  accentColor: string
  display?: 'compact' | 'inline'
  disabled?: boolean
  testID?: string
}

export function DateField({
  value,
  onValueChange,
  accentColor,
  display = 'compact',
  disabled = false,
  testID,
}: DateFieldProps) {
  const [androidDialogOpen, setAndroidDialogOpen] = useState(false)
  const colors = useThemeColors()

  if (Platform.OS === 'android') {
    return (
      <View>
        <Pressable
          accessibilityRole="button"
          testID={testID}
          disabled={disabled}
          onPress={() => { setAndroidDialogOpen(true) }}
          style={({ pressed }) => [
            styles.button,
            { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={[styles.buttonLabel, { color: colors.textPrimary }, tabularNums]}>{isoDay(value)}</Text>
        </Pressable>
        {androidDialogOpen ? (
          <DateTimePicker
            value={value}
            mode="date"
            presentation="dialog"
            accentColor={accentColor}
            onValueChange={(_event, date) => {
              setAndroidDialogOpen(false)
              onValueChange(date)
            }}
            onDismiss={() => { setAndroidDialogOpen(false) }}
          />
        ) : null}
      </View>
    )
  }

  return (
    <DateTimePicker
      value={value}
      mode="date"
      display={display}
      presentation="inline"
      accentColor={accentColor}
      disabled={disabled}
      onValueChange={(_event, date) => onValueChange(date)}
      testID={testID}
    />
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 12,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
})