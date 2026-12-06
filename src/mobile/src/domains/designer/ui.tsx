import type { ReactNode } from 'react'
import { Pressable, type PressableProps, type StyleProp, type TextInput, type TextInputProps, type TextStyle, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { tabularNums, useThemeColors, type ThemeColors } from '@/theme/colors'

export function useIsDarkScheme(): boolean {
  return useColorScheme() === 'dark'
}

export interface DesignerTone {
  surface: string
  border: string
  accent: string
}

export function designerTones(colors: ThemeColors, dark: boolean) {
  return {
    warning: dark
      ? { surface: '#2b1d10', border: '#6d4017', accent: '#fbbf77' }
      : { surface: '#fff4e8', border: '#f0c08a', accent: '#b45309' },
    danger: dark
      ? { surface: '#3b1416', border: '#7f1d1d', accent: colors.destructive }
      : { surface: '#fef2f2', border: '#fecaca', accent: '#b91c1c' },
    success: dark
      ? { surface: '#14351f', border: '#166534', accent: '#4ade80' }
      : { surface: '#f0fdf4', border: '#bbf7d0', accent: '#15803d' },
    info: dark
      ? { surface: colors.accentBlueDim, border: colors.accent, accent: colors.accent }
      : { surface: '#eff6ff', border: '#bfdbfe', accent: '#1d4ed8' },
  }
}

export type DesignerToneName = keyof ReturnType<typeof designerTones>

interface DesignerBannerProps {
  tone: DesignerToneName
  title: string
  message?: string
  testID?: string
}

export function DesignerBanner({ tone, title, message, testID }: DesignerBannerProps) {
  const colors = useThemeColors()
  const dark = useIsDarkScheme()
  const palette = designerTones(colors, dark)
  const resolved = palette[tone]
  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        { backgroundColor: resolved.surface, borderColor: resolved.border },
      ]}
    >
      <View style={[styles.bannerAccent, { backgroundColor: resolved.accent }]} />
      <View style={styles.bannerBody}>
        <Text style={[styles.bannerTitle, { color: colors.textPrimary }]}>{title}</Text>
        {message ? (
          <Text style={[styles.bannerMessage, { color: colors.textSecondary }]}>{message}</Text>
        ) : null}
      </View>
    </View>
  )
}

interface DesignerButtonProps extends Omit<PressableProps, 'style'> {
  label: string
  variant?: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  busy?: boolean
  buttonStyle?: StyleProp<TextStyle>
}

export function DesignerButton({
  label,
  variant = 'secondary',
  disabled = false,
  busy = false,
  buttonStyle,
  ...rest
}: DesignerButtonProps) {
  const colors = useThemeColors()
  const blocked = disabled || busy
  const background = variant === 'primary'
    ? colors.accent
    : variant === 'danger'
      ? colors.destructive
      : colors.bgElevated
  const foreground = variant === 'secondary' ? colors.textPrimary : colors.onAccent
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked, busy }}
      disabled={blocked}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          borderColor: variant === 'secondary' ? colors.borderSubtle : 'transparent',
          opacity: blocked ? 0.5 : pressed ? 0.85 : 1,
        },
        buttonStyle,
      ]}
      {...rest}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.buttonLabel,
          tabularNums,
          { color: foreground },
        ]}
      >
        {busy ? '…' : label}
      </Text>
    </Pressable>
  )
}

interface DesignerInputProps extends Omit<TextInputProps, 'style' | 'value'> {
  label: string
  value: string
  onValueChange: (value: string) => void
  containerStyle?: StyleProp<TextStyle>
}

export function DesignerInput({ label, value, onValueChange, containerStyle, ...rest }: DesignerInputProps) {
  const colors = useThemeColors()
  return (
    <View style={containerStyle}>
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onValueChange}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.input,
          tabularNums,
          { color: colors.textPrimary, backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
        ]}
        {...rest}
      />
    </View>
  )
}

interface DesignerCardProps {
  children: ReactNode
  style?: StyleProp<TextStyle>
  testID?: string
}

export function DesignerCard({ children, style, testID }: DesignerCardProps) {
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

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    marginVertical: 6,
  },
  bannerAccent: {
    width: 4,
    alignSelf: 'stretch',
  },
  bannerBody: {
    flex: 1,
    padding: 12,
    gap: 2,
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  bannerMessage: {
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  input: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 10,
  },
})
