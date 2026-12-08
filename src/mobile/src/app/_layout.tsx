import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { useColorScheme } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SessionProvider, useSession } from '@/domains/auth/session'
import { EntryProvider } from '@/domains/entry'
import { hydrateDevicePrefs } from '@/domains/settings'
import { useThemeColors } from '@/theme/colors'

SplashScreen.preventAutoHideAsync()

function RootNavigator() {
  const { status } = useSession()
  const scheme = useColorScheme()
  const colors = useThemeColors()

  useEffect(() => {
    void hydrateDevicePrefs()
  }, [])

  useEffect(() => {
    if (status !== 'restoring') SplashScreen.hideAsync()
  }, [status])

  if (status === 'restoring') return null

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.bgBase,
      card: colors.bgSurface,
      text: colors.textPrimary,
      secondaryText: colors.textSecondary,
      border: colors.borderSubtle,
      notification: colors.destructive,
    },
  }

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <EntryProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </EntryProvider>
    </ThemeProvider>
  )
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SessionProvider>
        <RootNavigator />
      </SessionProvider>
    </GestureHandlerRootView>
  )
}
