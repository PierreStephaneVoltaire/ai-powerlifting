import { StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'

export interface GatedPlaceholderProps {
  testID?: string
}

export function GatedPlaceholder({ testID = 'gated-placeholder' }: GatedPlaceholderProps) {
  const colors = useThemeColors()

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View
        testID={testID}
        style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
      >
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
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
  },
  empty: {
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
})