import { useEffect } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSession } from '@/domains/auth/session'
import { useThemeColors } from '@/theme/colors'

export default function AuthCallbackRoute() {
  const colors = useThemeColors()
  const router = useRouter()
  const { status } = useSession()

  useEffect(() => {
    if (status === 'signed-in' || status === 'signed-out') {
      router.replace('/')
    }
  }, [status, router])

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgBase, gap: 12 }}>
      <ActivityIndicator color={colors.accent} />
      <Text style={{ color: colors.textSecondary, fontSize: 14 }}>Completing sign-in…</Text>
    </View>
  )
}