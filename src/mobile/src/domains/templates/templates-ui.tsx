import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors, type ThemeColors } from '@/theme/colors'

export const CARD_RADIUS = 14
export const SCREEN_RADIUS = 16

export function cardStyle(colors: ThemeColors): object {
  return {
    backgroundColor: colors.bgSurface,
    borderColor: colors.borderSubtle,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: CARD_RADIUS,
    padding: 14,
    gap: 8,
  }
}

export function ActionButton({
  label,
  testID,
  onPress,
  prominent = false,
  destructive = false,
  disabled = false,
  busy = false,
}: {
  label: string
  testID?: string
  onPress?: () => void
  prominent?: boolean
  destructive?: boolean
  disabled?: boolean
  busy?: boolean
}) {
  const colors = useThemeColors()
  const inactive = disabled || busy
  const background = destructive ? colors.destructive : prominent ? colors.accent : colors.bgElevated
  const foreground = destructive || prominent ? colors.onAccent : colors.textPrimary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      testID={testID}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        { backgroundColor: background, opacity: inactive ? 0.55 : pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={foreground} /> : null}
      <Text style={[styles.actionLabel, { color: foreground }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

export function Badge({
  label,
  testID,
  tone = 'neutral',
}: {
  label: string
  testID?: string
  tone?: 'neutral' | 'accent' | 'warning' | 'danger' | 'success'
}) {
  const colors = useThemeColors()
  const toneColor =
    tone === 'accent'
      ? colors.accentBlueDim
      : tone === 'warning'
        ? colors.statusSkippedDim
        : tone === 'danger'
          ? colors.statusFailedDim
          : tone === 'success'
            ? colors.statusCompletedDim
            : colors.bgElevated
  const toneText =
    tone === 'accent'
      ? colors.accent
      : tone === 'warning'
        ? colors.statusSkipped
        : tone === 'danger'
          ? colors.statusFailed
          : tone === 'success'
            ? colors.statusCompleted
            : colors.textSecondary
  return (
    <View testID={testID} style={[styles.badge, { backgroundColor: toneColor }]}>
      <Text style={[styles.badgeLabel, { color: toneText }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
}

export function SectionHeading({ title, testID }: { title: string; testID?: string }) {
  const colors = useThemeColors()
  return (
    <Text testID={testID} style={[styles.sectionHeading, { color: colors.textPrimary }]}>
      {title}
    </Text>
  )
}

export function Banner({
  message,
  testID,
  tone = 'danger',
}: {
  message: string
  testID?: string
  tone?: 'danger' | 'warning' | 'info'
}) {
  const colors = useThemeColors()
  const background =
    tone === 'warning' ? colors.statusSkippedDim : tone === 'info' ? colors.accentBlueDim : colors.statusFailedDim
  const foreground =
    tone === 'warning' ? colors.statusSkipped : tone === 'info' ? colors.accent : colors.statusFailed
  return (
    <View testID={testID} style={[styles.banner, { backgroundColor: background }]}>
      <Text style={[styles.bannerText, { color: foreground }]}>{message}</Text>
    </View>
  )
}

export function LoadingBlock({ label }: { label?: string }) {
  const colors = useThemeColors()
  return (
    <View testID="templates-loading" style={styles.centerBlock}>
      <ActivityIndicator color={colors.accent} />
      <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{label ?? t('common.loading')}</Text>
    </View>
  )
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const colors = useThemeColors()
  return (
    <View testID="templates-error" style={styles.centerBlock}>
      <Text style={[styles.errorText, { color: colors.statusFailed }]}>{message}</Text>
      {onRetry ? (
        <ActionButton label={t('common.retry')} testID="templates-error-retry" onPress={onRetry} prominent />
      ) : null}
    </View>
  )
}

export function EmptyBlock({ message }: { message: string }) {
  const colors = useThemeColors()
  return (
    <View testID="templates-empty" style={styles.centerBlock}>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{message}</Text>
    </View>
  )
}

export function FieldLabel({ label }: { label: string }) {
  const colors = useThemeColors()
  return (
    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{label}</Text>
  )
}

export function TextField({
  label,
  value,
  onChange,
  testID,
  placeholder,
  disabled = false,
  multiline = false,
  numberOfLines = 3,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  testID?: string
  placeholder?: string
  disabled?: boolean
  multiline?: boolean
  numberOfLines?: number
}) {
  const colors = useThemeColors()
  return (
    <View style={styles.field}>
      <FieldLabel label={label} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        editable={!disabled}
        multiline={multiline}
        numberOfLines={multiline ? numberOfLines : 1}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          {
            backgroundColor: colors.bgElevated,
            borderColor: colors.borderSubtle,
            color: colors.textPrimary,
            opacity: disabled ? 0.55 : 1,
          },
        ]}
      />
    </View>
  )
}

export function CoachCueBanner({
  note,
  label,
  testID,
  compact = false,
}: {
  note: string | undefined | null
  label?: string
  testID?: string
  compact?: boolean
}) {
  const colors = useThemeColors()
  const trimmed = typeof note === 'string' ? note.trim() : ''
  if (!trimmed) return null
  return (
    <View
      testID={testID}
      style={[
        styles.coachCue,
        compact && styles.coachCueCompact,
        {
          backgroundColor: colors.accentBlueDim,
          borderLeftColor: colors.accent,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <Text style={[styles.coachCueLabel, { color: colors.accent }]} numberOfLines={1}>
        {label ?? t('templates.coachCueBadge')}
      </Text>
      <Text style={[styles.coachCueText, { color: colors.textPrimary }]} numberOfLines={compact ? 2 : undefined}>
        {trimmed}
      </Text>
    </View>
  )
}

export function NumericField({
  label,
  value,
  onChange,
  testID,
  placeholder,
  disabled = false,
  multiline = false,
  numberOfLines = 3,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  testID?: string
  placeholder?: string
  disabled?: boolean
  multiline?: boolean
  numberOfLines?: number
}) {
  const colors = useThemeColors()
  return (
    <View style={styles.field}>
      <FieldLabel label={label} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        editable={!disabled}
        multiline={multiline}
        numberOfLines={multiline ? numberOfLines : 1}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          {
            backgroundColor: colors.bgElevated,
            borderColor: colors.borderSubtle,
            color: colors.textPrimary,
            opacity: disabled ? 0.55 : 1,
          },
        ]}
      />
    </View>
  )
}

export function CoachCueBanner({
  note,
  label,
  testID,
  compact = false,
}: {
  note: string | undefined | null
  label?: string
  testID?: string
  compact?: boolean
}) {
  const colors = useThemeColors()
  const trimmed = typeof note === 'string' ? note.trim() : ''
  if (!trimmed) return null
  return (
    <View
      testID={testID}
      style={[
        styles.coachCue,
        compact && styles.coachCueCompact,
        {
          backgroundColor: colors.accentBlueDim,
          borderLeftColor: colors.accent,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <Text style={[styles.coachCueLabel, { color: colors.accent }]} numberOfLines={1}>
        {label ?? t('templates.coachCueBadge')}
      </Text>
      <Text style={[styles.coachCueText, { color: colors.textPrimary }]} numberOfLines={compact ? 2 : undefined}>
        {trimmed}
      </Text>
    </View>
  )
}

export function NumericField({
  label,
  value,
  onChange,
  testID,
  placeholder,
  disabled = false,
  highContrast = false,
  multiline = false,
  numberOfLines = 3,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  testID?: string
  placeholder?: string
  disabled?: boolean
  highContrast?: boolean
  multiline?: boolean
  numberOfLines?: number
}) {
  const colors = useThemeColors()
  return (
    <View style={styles.field}>
      <FieldLabel label={label} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={highContrast ? colors.textSecondary : colors.textMuted}
        editable={!disabled}
        keyboardType={multiline ? 'default' : 'numeric'}
        multiline={multiline}
        numberOfLines={multiline ? numberOfLines : 1}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          {
            backgroundColor: colors.bgElevated,
            borderColor: highContrast ? colors.textSecondary : colors.borderSubtle,
            color: colors.textPrimary,
            opacity: disabled ? 0.55 : 1,
          },
          !multiline && tabularNums,
        ]}
      />
    </View>
  )
}

export function MetaRow({ label, value }: { label: string; value: string }) {
  const colors = useThemeColors()
  return (
    <View style={styles.metaRow}>
      <Text style={[styles.metaLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.metaValue, { color: colors.textSecondary }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  )
}

export function InfoLine({ children }: { children: ReactNode }) {
  const colors = useThemeColors()
  return (
    <Text style={[styles.infoLine, { color: colors.textSecondary }]}>{children}</Text>
  )
}

const styles = StyleSheet.create({
  action: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  badge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  badgeLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  banner: {
    borderRadius: 12,
    padding: 12,
  },
  bannerText: {
    fontSize: 13,
    lineHeight: 18,
  },
  centerBlock: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 14,
  },
  errorText: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    minHeight: 44,
  },
  inputMultiline: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  metaLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  metaValue: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
  infoLine: {
    fontSize: 13,
    lineHeight: 18,
  },
  coachCue: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  coachCueCompact: {
    paddingVertical: 6,
  },
  coachCueLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  coachCueText: {
    fontSize: 13,
    lineHeight: 18,
  },
})


export function durationMeta(weeks: number, days: number): string {
  if (weeks === 1 && days === 1) return t('templates.weeksDaysMetaOneBoth')
  if (weeks === 1) return t('templates.weeksDaysMetaOneWeek', { days })
  if (days === 1) return t('templates.weeksDaysMetaOneDay', { weeks })
  return t('templates.weeksDaysMeta', { weeks, days })
}
