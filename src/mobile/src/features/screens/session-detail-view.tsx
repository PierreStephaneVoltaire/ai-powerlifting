import { useLocalSearchParams } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { firstParam } from '@/features/screens/route-params'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'

export function SessionDetailView() {
  const colors = useThemeColors()
  const params = useLocalSearchParams()
  const date = firstParam(params.date)
  const index = firstParam(params.index)

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View
        testID="session-detail-view"
        style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
      >
        {date ? (
          <Text style={[styles.context, { color: colors.textPrimary }, tabularNums]}>{date}</Text>
        ) : null}
        {index ? (
          <Text style={[styles.contextMuted, { color: colors.textSecondary }, tabularNums]}>{index}</Text>
        ) : null}
        <Text style={[styles.empty, { color: colors.textSecondary }]}>{t('common.empty')}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 6,
  },
  context: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 22,
  },
  contextMuted: {
    fontSize: 15,
    lineHeight: 21,
  },
  empty: {
    fontSize: 15,
    lineHeight: 21,
    marginTop: 6,
  },
})