import { type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'

export function ToolScreen({ testID, children }: { testID: string; children: ReactNode }) {
  const colors = useThemeColors()
  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      {children}
    </View>
  )
}

export function ToolCard({ children, style, testID }: { children: ReactNode; style?: object; testID?: string }) {
  const colors = useThemeColors()
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function CardTitle({ children }: { children: string }) {
  const colors = useThemeColors()
  return <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{children}</Text>
}

export function SectionLabel({ children }: { children: string }) {
  const colors = useThemeColors()
  return <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{children}</Text>
}

export function FieldLabel({ children }: { children: string }) {
  const colors = useThemeColors()
  return <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{children}</Text>
}

export interface ToolInputProps {
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  testID?: string
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad'
}

export function ToolInput({ value, onChangeText, placeholder, testID, keyboardType = 'decimal-pad' }: ToolInputProps) {
  const colors = useThemeColors()
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      keyboardType={keyboardType}
      placeholder={placeholder}
      placeholderTextColor={colors.textMuted}
      testID={testID}
      style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
    />
  )
}

export interface SegmentedProps<T extends string> {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  testIDPrefix?: string
}

export function Segmented<T extends string>({ options, value, onChange, testIDPrefix }: SegmentedProps<T>) {
  const colors = useThemeColors()
  return (
    <View style={styles.segmentRow}>
      {options.map(option => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            testID={testIDPrefix ? `${testIDPrefix}-${option.value}` : undefined}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segment,
              {
                backgroundColor: active ? colors.accent : colors.bgElevated,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export interface StatCellProps {
  label: string
  value: string
  valueColor?: string
  testID?: string
}

export function StatCell({ label, value, valueColor, testID }: StatCellProps) {
  const colors = useThemeColors()
  return (
    <View style={[styles.statCell, { backgroundColor: colors.bgElevated }]}>
      <Text style={[styles.statLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text
        testID={testID}
        style={[
          styles.statValue,
          { color: valueColor ?? colors.textPrimary },
          tabularNums,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  )
}

export function StatRow({ children }: { children: ReactNode }) {
  return <View style={styles.statRow}>{children}</View>
}

export function LoadingBlock() {
  const colors = useThemeColors()
  return (
    <View style={styles.loadingBlock}>
      <ActivityIndicator color={colors.accent} />
      <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
    </View>
  )
}

export function ErrorBlock({ onRetry }: { onRetry: () => void }) {
  const colors = useThemeColors()
  return (
    <ToolCard testID="tools-error-block">
      <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.error')}</Text>
      <Pressable
        accessibilityRole="button"
        testID="tools-retry"
        onPress={onRetry}
        style={({ pressed }) => [
          styles.retry,
          { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
      </Pressable>
    </ToolCard>
  )
}

export function HintText({ children }: { children: string }) {
  const colors = useThemeColors()
  return <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{children}</Text>
}

export function EmptyText({ children }: { children: string }) {
  const colors = useThemeColors()
  return <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>{children}</Text>
}

export function DataRow({ left, right, rightColor, testID }: { left: string; right: string; rightColor?: string; testID?: string }) {
  const colors = useThemeColors()
  return (
    <View style={styles.dataRow}>
      <Text style={[styles.dataLeft, { color: colors.textSecondary }]}>{left}</Text>
      <Text
        testID={testID}
        style={[
          styles.dataRight,
          { color: rightColor ?? colors.textPrimary },
          tabularNums,
        ]}
      >
        {right}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
    gap: 14,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  segment: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statCell: {
    flex: 1,
    borderRadius: 12,
    padding: 10,
    gap: 2,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  loadingBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  retry: {
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  dataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 30,
  },
  dataLeft: {
    fontSize: 14,
    flex: 1,
  },
  dataRight: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'right',
  },
})
