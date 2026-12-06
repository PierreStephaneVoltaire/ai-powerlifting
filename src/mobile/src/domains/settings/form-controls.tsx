import { type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { useThemeColors, tabularNums, type ThemeColors } from '@/theme/colors'

export interface SegmentOption<T extends string> {
  value: T
  label: string
}

export interface SegmentedPickerProps<T extends string> {
  value: T | null
  options: SegmentOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  testID?: string
}

export function SegmentedPicker<T extends string>({ value, options, onChange, disabled = false, testID }: SegmentedPickerProps<T>) {
  const colors = useThemeColors()
  return (
    <View testID={testID} style={styles.segmentRow}>
      {options.map(option => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled }}
            testID={testID ? `${testID}-${option.value}` : undefined}
            onPress={() => {
              if (!disabled) onChange(option.value)
            }}
            style={({ pressed }) => [
              styles.segment,
              {
                backgroundColor: active ? colors.accent : colors.bgElevated,
                borderColor: active ? colors.accent : colors.borderSubtle,
                opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.segmentText, { color: active ? colors.onAccent : colors.textSecondary }]}>{option.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export interface FormCardProps {
  title?: string
  children: ReactNode
  testID?: string
}

export function FormCard({ title, children, testID }: FormCardProps) {
  const colors = useThemeColors()
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
      {title ? <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{title}</Text> : null}
      {children}
    </View>
  )
}

export interface FieldLabelProps {
  label: string
  colors?: ThemeColors
}

export function FieldLabel({ label, colors }: FieldLabelProps) {
  const theme = useThemeColors()
  const resolved = colors ?? theme
  return <Text style={[styles.fieldLabel, { color: resolved.textSecondary }]}>{label}</Text>
}

export interface TextInputFieldProps {
  label: string
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  multiline?: boolean
  keyboardType?: 'default' | 'decimal-pad' | 'email-address'
  maxLength?: number
  editable?: boolean
  testID?: string
  autoCapitalize?: 'none' | 'sentences' | 'words'
}

export function TextInputField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  keyboardType = 'default',
  maxLength,
  editable = true,
  testID,
  autoCapitalize,
}: TextInputFieldProps) {
  const colors = useThemeColors()
  return (
    <View style={styles.field}>
      <FieldLabel label={label} colors={colors} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        keyboardType={keyboardType}
        maxLength={maxLength}
        editable={editable}
        accessibilityLabel={label}
        testID={testID}
        autoCapitalize={autoCapitalize}
        style={[
          multiline ? styles.textArea : styles.input,
          { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase, opacity: editable ? 1 : 0.6 },
        ]}
      />
    </View>
  )
}

export interface ToggleRowProps {
  label: string
  value: boolean
  onValueChange: (value: boolean) => void
  disabled?: boolean
  testID?: string
}

export function ToggleRow({ label, value, onValueChange, disabled = false, testID }: ToggleRowProps) {
  const colors = useThemeColors()
  return (
    <View style={styles.toggleRow}>
      <Text style={[styles.toggleLabel, { color: colors.textPrimary }]}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        testID={testID}
        trackColor={{ false: colors.borderSubtle, true: colors.accent }}
        thumbColor={colors.bgSurface}
      />
    </View>
  )
}

export interface StatusPillProps {
  label: string
  tone: 'accent' | 'success' | 'warning' | 'muted' | 'danger'
  testID?: string
}

export function StatusPill({ label, tone, testID }: StatusPillProps) {
  const colors = useThemeColors()
  const colorMap: Record<StatusPillProps['tone'], string> = {
    accent: colors.accent,
    success: colors.statusCompleted,
    warning: colors.statusSkipped,
    muted: colors.textMuted,
    danger: colors.destructive,
  }
  const tintMap: Record<StatusPillProps['tone'], string> = {
    accent: colors.accentBlueDim,
    success: colors.statusCompletedDim,
    warning: colors.statusSkippedDim,
    muted: colors.bgElevated,
    danger: colors.statusFailedDim,
  }
  return (
    <View testID={testID} style={[styles.pill, { backgroundColor: tintMap[tone], borderColor: colorMap[tone] }]}>
      <Text style={[styles.pillText, { color: colorMap[tone] }]}>{label}</Text>
    </View>
  )
}

export interface PrimaryButtonProps {
  label: string
  onPress: () => void
  disabled?: boolean
  busy?: boolean
  tone?: 'primary' | 'danger'
  testID?: string
}

export function PrimaryButton({ label, onPress, disabled = false, busy = false, tone = 'primary', testID }: PrimaryButtonProps) {
  const colors = useThemeColors()
  const background = tone === 'danger' ? colors.destructive : colors.accent
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      testID={testID}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: background, opacity: disabled || busy ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={[styles.buttonText, { color: colors.onAccent }]}>{label}</Text>}
    </Pressable>
  )
}

export interface ErrorNoteProps {
  message: string | null
  testID?: string
}

export function ErrorNote({ message, testID }: ErrorNoteProps) {
  const colors = useThemeColors()
  if (!message) return null
  return (
    <View testID={testID} style={[styles.errorBox, { borderColor: colors.destructive, backgroundColor: colors.statusFailedDim }]}>
      <Text style={[styles.errorText, { color: colors.statusFailed }]}>{message}</Text>
    </View>
  )
}

export interface LoadingRowProps {
  testID?: string
}

export function LoadingRow({ testID = 'loading-row' }: LoadingRowProps) {
  const colors = useThemeColors()
  return (
    <View testID={testID} style={styles.loadingRow}>
      <ActivityIndicator color={colors.accent} />
    </View>
  )
}

export interface EmptyNoteProps {
  message: string
  testID?: string
}

export function EmptyNote({ message, testID }: EmptyNoteProps) {
  const colors = useThemeColors()
  return (
    <View testID={testID} style={[styles.emptyBox, { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface }]}>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{message}</Text>
    </View>
  )
}

export interface MetricRowProps {
  label: string
  value: string
  testID?: string
}

export function MetricRow({ label, value, testID }: MetricRowProps) {
  const colors = useThemeColors()
  return (
    <View testID={testID} style={styles.metricRow}>
      <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: colors.textPrimary }, tabularNums]}>{value}</Text>
    </View>
  )
}

export const cardGap = 12

const styles = StyleSheet.create({
  segmentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  segment: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
  },
  field: {
    gap: 2,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  textArea: {
    minHeight: 88,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  toggleLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  button: {
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  errorText: {
    fontSize: 14,
    lineHeight: 19,
  },
  loadingRow: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  emptyBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  metricLabel: {
    fontSize: 14,
    flexShrink: 1,
  },
  metricValue: {
    fontSize: 15,
    fontWeight: '700',
  },
})
