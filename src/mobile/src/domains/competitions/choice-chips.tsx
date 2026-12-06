import { Pressable, StyleSheet, Text, View } from 'react-native'
import { AppIcon } from '@/ui/app-icon'
import { tabularNums, useThemeColors } from '@/theme/colors'

export interface ChoiceOption<T extends string> {
  value: T
  label: string
}

export interface ChoiceChipsProps<T extends string> {
  options: readonly ChoiceOption<T>[]
  value: T | null
  onSelect: (value: T) => void
  disabled?: boolean
  testID?: string
}

export function ChoiceChips<T extends string>({
  options,
  value,
  onSelect,
  disabled = false,
  testID,
}: ChoiceChipsProps<T>) {
  const colors = useThemeColors()
  return (
    <View style={styles.row} testID={testID}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => onSelect(option.value)}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: active ? colors.accent : colors.bgElevated,
                borderColor: active ? colors.accent : colors.borderSubtle,
                opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                { color: active ? colors.onAccent : colors.textSecondary },
                tabularNums,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export interface ToggleChipProps {
  label: string
  checked: boolean
  onToggle: (checked: boolean) => void
  disabled?: boolean
  testID?: string
}

export function ToggleChip({ label, checked, onToggle, disabled = false, testID }: ToggleChipProps) {
  const colors = useThemeColors()
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onToggle(!checked)}
      testID={testID}
      style={({ pressed }) => [
        styles.toggle,
        {
          backgroundColor: checked ? colors.accentBlueDim : colors.bgElevated,
          borderColor: checked ? colors.accent : colors.borderSubtle,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.toggleContent}>
        {checked ? (
          <AppIcon ios="checkmark" android="check" size={13} color={colors.accent} />
        ) : null}
        <Text style={[styles.toggleText, { color: checked ? colors.accent : colors.textSecondary }]}>
          {label}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  toggle: {
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  toggleContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  toggleText: {
    fontSize: 13,
    fontWeight: '600',
  },
})
