import { Link } from 'expo-router'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'

export function LandingView() {
  const colors = useThemeColors()
  const insets = useSafeAreaInsets()
  const features = [
    { title: t('landing.featureMeetTitle'), body: t('landing.featureMeetBody') },
    { title: t('landing.featureLogTitle'), body: t('landing.featureLogBody') },
    { title: t('landing.featurePeakTitle'), body: t('landing.featurePeakBody') },
    { title: t('landing.featureShareTitle'), body: t('landing.featureShareBody') },
  ]

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 48, gap: 24 }}
      contentInsetAdjustmentBehavior="never"
    >
      <View style={{ gap: 12 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 32, fontWeight: '800', lineHeight: 38 }}>
          {t('landing.title')}
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 16 }}>{t('landing.tagline')}</Text>
        <Link href="/profiles" asChild>
          <Pressable
            accessibilityRole="link"
            style={({ pressed }) => ({
              marginTop: 4,
              minHeight: 48,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.accent,
              paddingHorizontal: 20,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
              {t('landing.findLifters')}
            </Text>
          </Pressable>
        </Link>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Link href="/login" asChild>
            <Pressable
              accessibilityRole="link"
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 44,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                backgroundColor: colors.bgSurface,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>
                {t('nav.signIn')}
              </Text>
            </Pressable>
          </Link>
          <Link href="/login" asChild>
            <Pressable
              accessibilityRole="link"
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 44,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                backgroundColor: colors.bgSurface,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>
                {t('nav.signUp')}
              </Text>
            </Pressable>
          </Link>
        </View>
        <Link href="/about" asChild>
          <Pressable
            accessibilityRole="link"
            hitSlop={8}
            style={({ pressed }) => ({
              alignSelf: 'center',
              minHeight: 44,
              justifyContent: 'center',
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text style={{ color: colors.textSecondary, fontSize: 14, fontWeight: '600' }}>
              {t('nav.about')}
            </Text>
          </Pressable>
        </Link>
      </View>

      <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />

      <View style={{ gap: 16 }}>
        {features.map(feature => (
          <View
            key={feature.title}
            style={{
              padding: 16,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              backgroundColor: colors.bgSurface,
              gap: 4,
            }}
          >
            <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>{feature.title}</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{feature.body}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  )
}
