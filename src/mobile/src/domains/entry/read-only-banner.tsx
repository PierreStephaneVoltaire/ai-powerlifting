import { Pressable, StyleSheet, Text } from 'react-native'
import { router } from 'expo-router'
import { useThemeColors } from '@/theme/colors'
import { t } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'

export interface ReadOnlyBannerProps {
  testID?: string
}

export function ReadOnlyBanner({ testID = 'read-only-banner' }: ReadOnlyBannerProps) {
  const colors = useThemeColors()
  const { viewingOther, readOnly, access, selectAthlete } = useEntry()
  if (!viewingOther) return null

  const name = access?.athlete_display_name

  const returnToOwn = async () => {
    try {
      await selectAthlete(null)
    } catch {
      // navigation still proceeds; the next read re-resolves access
    }
    router.replace('/dashboard')
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('entryBanner.returnToOwn')}
      testID={testID}
      onPress={() => { void returnToOwn() }}
      style={({ pressed }) => [
        styles.banner,
        { backgroundColor: colors.accentBlueDim, borderColor: colors.accent, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('entryBanner.viewing')}{name ? ` — ${name}` : ''}
      </Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {readOnly ? t('entryBanner.readOnlyHint') : t('entryBanner.delegateEditHint')}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
})