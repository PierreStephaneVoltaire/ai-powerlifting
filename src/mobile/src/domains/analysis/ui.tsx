import { type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useThemeColors } from '@/theme/colors'

export const CARD_RADIUS = 14
export const CHIP_RADIUS = 12

export function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  const colors = useThemeColors()
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      {children}
    </View>
  )
}

export function CardTitle({ children, color }: { children: ReactNode; color?: string }) {
  const colors = useThemeColors()
  return (
    <Text style={[styles.cardTitle, { color: color ?? colors.textPrimary }]}>{children}</Text>
  )
}

export function Row({ children, style, testID }: { children: ReactNode; style?: object; testID?: string }) {
  return (
    <View testID={testID} style={[styles.row, style]}>
      {children}
    </View>
  )
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  const colors = useThemeColors()
  return (
    <Text style={[styles.metaText, { color: colors.textMuted }, style]}>{children}</Text>
  )
}

export function Body({ children, style }: { children: ReactNode; style?: object }) {
  const colors = useThemeColors()
  return (
    <Text style={[styles.bodyText, { color: colors.textSecondary }, style]}>{children}</Text>
  )
}

export function Chip({
  label,
  active,
  onPress,
  testID,
  disabled,
}: {
  label: string
  active?: boolean
  onPress?: () => void
  testID?: string
  disabled?: boolean
}) {
  const colors = useThemeColors()
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? colors.accent : colors.bgElevated,
          borderColor: active ? colors.accent : colors.borderSubtle,
          opacity: pressed || disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text
        style={{
          color: active ? colors.onAccent : colors.textSecondary,
          fontSize: 12,
          fontWeight: '600',
        }}
      >
        {label}
      </Text>
    </Pressable>
  )
}

export function LinkButton({
  label,
  onPress,
  testID,
  disabled,
}: {
  label: string
  onPress: () => void
  testID?: string
  disabled?: boolean
}) {
  const colors = useThemeColors()
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: colors.bgElevated,
          borderColor: colors.borderSubtle,
          opacity: pressed || disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}

export function Badge({ label, tone }: { label: string; tone?: 'accent' | 'danger' | 'warning' | 'muted' }) {
  const colors = useThemeColors()
  const toneColor = tone === 'danger'
    ? colors.statusFailed
    : tone === 'warning'
      ? colors.statusSkipped
      : tone === 'accent'
        ? colors.accent
        : colors.textSecondary
  return (
    <View style={[styles.badge, { backgroundColor: colors.bgElevated, borderColor: toneColor }]}>
      <Text style={{ color: toneColor, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  )
}

export function DataRow({
  label,
  value,
  valueStyle,
}: {
  label: ReactNode
  value: ReactNode
  valueStyle?: object
}) {
  const colors = useThemeColors()
  return (
    <View style={styles.dataRow}>
      <Text style={[styles.dataLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.dataValue, { color: colors.textPrimary }, valueStyle]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 18,
  },
  metaText: {
    fontSize: 11,
    lineHeight: 15,
  },
  chip: {
    borderRadius: CHIP_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  badge: {
    borderRadius: CHIP_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 3,
  },
  dataLabel: {
    flex: 1,
    fontSize: 12,
  },
  dataValue: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
  },
})
