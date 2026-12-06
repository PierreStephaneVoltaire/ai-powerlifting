import { type ReactNode } from 'react'
import { StyleSheet, Text, View, useColorScheme } from 'react-native'
import { useThemeColors } from '@/theme/colors'

export interface AccessNoticeProps {
  title: string
  message: string
  testID?: string
  children?: ReactNode
}

interface WarningTone {
  surface: string
  border: string
  accent: string
}

const lightTone: WarningTone = {
  surface: '#fff4e8',
  border: '#f0c08a',
  accent: '#b45309',
}

const darkTone: WarningTone = {
  surface: '#2b1d10',
  border: '#6d4017',
  accent: '#fbbf77',
}

export function AccessNotice({ title, message, testID, children }: AccessNoticeProps) {
  const colors = useThemeColors()
  const tone = useColorScheme() === 'dark' ? darkTone : lightTone

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View
        accessibilityLiveRegion="assertive"
        testID={testID}
        style={[styles.card, { backgroundColor: tone.surface, borderColor: tone.border }]}
      >
        <View style={[styles.accent, { backgroundColor: tone.accent }]} />
        <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
        <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>
        {children ? <View style={styles.actions}>{children}</View> : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 8,
  },
  accent: {
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  message: {
    fontSize: 15,
    lineHeight: 21,
  },
  actions: {
    gap: 10,
    marginTop: 8,
  },
})