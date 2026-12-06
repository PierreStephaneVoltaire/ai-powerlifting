import { Link } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'

export default function NotFoundScreen() {
  const colors = useThemeColors()
  const insets = useSafeAreaInsets()

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bgBase,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        padding: 24,
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 24,
      }}
    >
      <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700', textAlign: 'center' }}>
        {t('common.error')}
      </Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Link href="/" asChild>
          <Pressable
            accessibilityRole="link"
            style={({ pressed }) => ({
              minHeight: 48,
              justifyContent: 'center',
              paddingHorizontal: 20,
              borderRadius: 12,
              backgroundColor: colors.accent,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: colors.onAccent, fontWeight: '700' }}>{t('nav.home')}</Text>
          </Pressable>
        </Link>
        <Link href="/profiles" asChild>
          <Pressable
            accessibilityRole="link"
            style={({ pressed }) => ({
              minHeight: 48,
              justifyContent: 'center',
              paddingHorizontal: 20,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              backgroundColor: colors.bgSurface,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{t('nav.search')}</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  )
}