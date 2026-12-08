import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useThemeColors } from '@/theme/colors'
import { AppIcon } from './app-icon'
import { t } from '@/i18n/strings'

export interface DropdownOption<T extends string = string> {
  value: T
  label: string
  subtitle?: string
}

export interface DropdownSelectProps<T extends string = string> {
  label?: string
  value: T
  options: DropdownOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  placeholder?: string
  testID?: string
}

export function DropdownSelect<T extends string = string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  placeholder,
  testID,
}: DropdownSelectProps<T>) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(false)
  const selected = options.find((option) => option.value === value)

  return (
    <View style={styles.wrap}>
      {label ? (
        <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label || selected?.label || placeholder}
        disabled={disabled || options.length === 0}
        testID={testID}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.trigger,
          {
            backgroundColor: colors.bgSurface,
            borderColor: colors.borderSubtle,
            opacity: disabled ? 0.55 : pressed ? 0.8 : 1,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.triggerText,
            { color: selected ? colors.textPrimary : colors.textMuted },
          ]}
        >
          {selected?.label ?? placeholder ?? value}
        </Text>
        <AppIcon ios="chevron.up.chevron.down" android="unfold_more" size={14} color={colors.textMuted} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View
            style={[
              styles.sheet,
              { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
            ]}
          >
            <View style={[styles.sheetHeader, { borderBottomColor: colors.borderSubtle }]}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                {label || t('common.change')}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setOpen(false)}
                style={styles.closeButton}
              >
                <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '600' }}>
                  {t('common.close')}
                </Text>
              </Pressable>
            </View>
            <ScrollView style={styles.optionList} contentContainerStyle={styles.optionListContent}>
              {options.map((option) => {
                const active = option.value === value
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={testID ? `${testID}-option-${option.value}` : undefined}
                    onPress={() => {
                      onChange(option.value)
                      setOpen(false)
                    }}
                    style={({ pressed }) => [
                      styles.optionRow,
                      {
                        backgroundColor: active ? colors.accentBlueDim : 'transparent',
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <View style={styles.optionCopy}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.optionLabel,
                          { color: active ? colors.accent : colors.textPrimary },
                        ]}
                      >
                        {option.label}
                      </Text>
                      {option.subtitle ? (
                        <Text numberOfLines={1} style={[styles.optionSubtitle, { color: colors.textMuted }]}>
                          {option.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    {active ? (
                      <AppIcon ios="checkmark" android="check" size={16} color={colors.accent} />
                    ) : null}
                  </Pressable>
                )
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    gap: 4,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  trigger: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  triggerText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
    padding: 16,
    paddingBottom: 32,
  },
  sheet: {
    maxHeight: '70%',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
  },
  closeButton: {
    minHeight: 32,
    justifyContent: 'center',
    paddingLeft: 12,
  },
  optionList: {
    maxHeight: 380,
  },
  optionListContent: {
    padding: 8,
    gap: 4,
  },
  optionRow: {
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  optionLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  optionSubtitle: {
    fontSize: 12,
  },
})
