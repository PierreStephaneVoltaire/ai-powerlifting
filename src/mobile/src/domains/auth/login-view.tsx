import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useSession } from '@/domains/auth/session'
import { useThemeColors } from '@/theme/colors'

type HandoffState = 'idle' | 'opened' | 'failed'

export function LoginView() {
  const colors = useThemeColors()
  const { signIn, signUp } = useSession()
  const [handoff, setHandoff] = useState<HandoffState>('idle')

  const handle = async (action: () => Promise<void>) => {
    try {
      await action()
      setHandoff('opened')
    } catch {
      setHandoff('failed')
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View
        style={{
          gap: 16,
          padding: 24,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.borderSubtle,
          backgroundColor: colors.bgSurface,
          alignItems: 'center',
        }}
      >
        <Text style={{ color: colors.textPrimary, fontSize: 22, fontWeight: '700', textAlign: 'center' }}>
          {t('login.heading')}
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
          {t('login.subtitle')}
        </Text>

        {handoff === 'opened' ? (
          <View
            style={{
              width: '100%',
              gap: 4,
              padding: 12,
              borderRadius: 12,
              backgroundColor: colors.accentBlueDim,
            }}
          >
            <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>
              {t('login.openedBrowser')}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('login.browserHint')}</Text>
          </View>
        ) : null}

        {handoff === 'failed' ? (
          <Text style={{ color: colors.destructive, fontSize: 13, textAlign: 'center' }}>{t('login.failed')}</Text>
        ) : null}

        <Pressable
          onPress={() => void handle(signIn)}
          accessibilityRole="button"
          style={({ pressed }) => ({
            width: '100%',
            minHeight: 48,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.accent,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>{t('nav.signIn')}</Text>
        </Pressable>

        <Pressable
          onPress={() => void handle(signUp)}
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
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>{t('nav.signUp')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}