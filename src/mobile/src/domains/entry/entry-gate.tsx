import { type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useThemeColors } from '@/theme/colors'
import { t } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'
import { useSession } from '@/domains/auth'

export interface EntryGateProps {
  children: ReactNode
  testID?: string
  allowIncompleteOnboarding?: boolean
}

export function EntryGate({ children, testID = 'entry-gate', allowIncompleteOnboarding = false }: EntryGateProps) {
  const colors = useThemeColors()
  const { status: sessionStatus, signIn } = useSession()
  const { status, refresh } = useEntry()

  if (sessionStatus !== 'signed-in') {
    return (
      <View testID={`${testID}-signed-out`} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <Pressable
          accessibilityRole="button"
          testID="entry-gate-sign-in"
          onPress={() => { void signIn() }}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>{t('nav.signIn')}</Text>
        </Pressable>
      </View>
    )
  }

  if (status === 'loading') {
    return (
      <View testID={`${testID}-loading`} style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    )
  }

  if (status === 'error') {
    return (
      <View testID={`${testID}-error`} style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={[styles.errorTitle, { color: colors.textPrimary }]}>{t('entryGate.errorTitle')}</Text>
        <Text style={[styles.errorMessage, { color: colors.textSecondary }]}>{t('entryGate.errorMessage')}</Text>
        <Pressable
          accessibilityRole="button"
          testID="entry-gate-retry"
          onPress={() => { void refresh() }}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    )
  }

  if (status === 'needs-onboarding' && !allowIncompleteOnboarding) {
    return (
      <View testID={`${testID}-onboarding`} style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={[styles.errorTitle, { color: colors.textPrimary }]}>{t('entryGate.onboardingTitle')}</Text>
        <Text style={[styles.errorMessage, { color: colors.textSecondary }]}>{t('entryGate.onboardingMessage')}</Text>
        <Pressable
          accessibilityRole="button"
          testID="entry-gate-complete-onboarding"
          onPress={() => router.push('/onboarding')}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>{t('accessGate.editOnboarding')}</Text>
        </Pressable>
      </View>
    )
  }

  return <>{children}</>
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 6,
  },
  errorMessage: {
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 16,
  },
  primary: {
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  primaryText: {
    fontSize: 16,
    fontWeight: '600',
  },
})