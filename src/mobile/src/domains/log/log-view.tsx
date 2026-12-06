import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'

interface LogItem {
  key: 'notes' | 'supplements' | 'biometrics'
  titleKey: StringKey
  descriptionKey: StringKey
  path: '/notes' | '/supplements' | '/biometrics'
}

const LOG_ITEMS: LogItem[] = [
  {
    key: 'notes',
    titleKey: 'log.notesTitle',
    descriptionKey: 'log.notesDesc',
    path: '/notes',
  },
  {
    key: 'supplements',
    titleKey: 'log.supplementsTitle',
    descriptionKey: 'log.supplementsDesc',
    path: '/supplements',
  },
  {
    key: 'biometrics',
    titleKey: 'log.biometricsTitle',
    descriptionKey: 'log.biometricsDesc',
    path: '/biometrics',
  },
]

export interface LogViewProps {
  testID?: string
}

export function LogView({ testID = 'log-view' }: LogViewProps) {
  const colors = useThemeColors()

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.headerBlock}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>{t('log.title')}</Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>{t('log.subtitle')}</Text>
        </View>
        <View style={styles.list}>
          {LOG_ITEMS.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              testID={`log-link-${item.key}`}          
              onPress={() => { router.push(item.path) }}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: colors.bgSurface,
                  borderColor: colors.borderSubtle,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{t(item.titleKey)}</Text>
              <Text style={[styles.cardBody, { color: colors.textSecondary }]}>{t(item.descriptionKey)}</Text>
              <Text style={[styles.cardLink, { color: colors.accent }]}>{t('log.openLink')}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  headerBlock: {
    gap: 4,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 30,
  },
  headerSubtitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  list: {
    gap: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 6,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardBody: {
    fontSize: 14,
    lineHeight: 19,
  },
  cardLink: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
})
