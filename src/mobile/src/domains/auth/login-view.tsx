import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useSession } from '@/domains/auth/session'
import { useThemeColors } from '@/theme/colors'

export function LoginView() {
  const colors = useThemeColors()
  const { signIn, signUp, signingIn } = useSession()
  const [failed, setFailed] = useState(false)

  const handleSignIn = async () => {
    setFailed(false)
    try {
      await signIn()
    } catch {
      setFailed(true)
    }
  }

  const handleSignUp = async () => {
    setFailed(false)
    try {
      await signUp()
    } catch {
      setFailed(true)
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{ padding: 20, gap: 16 }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View
        style={{
          gap: 14,
          padding: 20,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.borderSubtle,
          backgroundColor: colors.bgSurface,
        }}
      >
        <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>
          {t('login.heading')}
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
          {t('login.subtitle')}
        </Text>

        {failed ? (
          <Text style={{ color: colors.destructive, fontSize: 13 }}>{t('login.failed')}</Text>
        ) : null}

        <Pressable
          onPress={() => void handleSignIn()}
          disabled={signingIn}
          accessibilityRole="button"
          style={({ pressed }) => ({
            width: '100%',
            minHeight: 48,
            borderRadius: 12,
            flexDirection: 'row',
            gap: 8,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.accent,
            opacity: signingIn ? 0.65 : pressed ? 0.85 : 1,
          })}
        >
          {signingIn ? <ActivityIndicator size="small" color={colors.onAccent} /> : null}
          <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
            {signingIn ? t('login.signingIn') : t('nav.signIn')}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void handleSignUp()}
          disabled={signingIn}
          accessibilityRole="button"
          style={({ pressed }) => ({
            width: '100%',
            minHeight: 48,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            backgroundColor: colors.bgElevated,
            opacity: signingIn ? 0.65 : pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>{t('nav.signUp')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}
