import { router, type Href } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'

interface ToolEntry {
  path: Href
  titleKey: StringKey
  descKey: StringKey
  icon: string
  testID: string
}

const TOOLS: ToolEntry[] = [
  { path: '/tools/plate', titleKey: 'tools.plate.title', descKey: 'tools.plate.desc', icon: '25', testID: 'plate' },
  { path: '/tools/dots', titleKey: 'tools.dots.title', descKey: 'tools.dots.desc', icon: 'DOTS', testID: 'dots' },
  { path: '/tools/weight', titleKey: 'tools.weight.title', descKey: 'tools.weight.desc', icon: 'BW', testID: 'weight' },
  { path: '/tools/percent', titleKey: 'tools.percent.title', descKey: 'tools.percent.desc', icon: '%', testID: 'percent' },
  { path: '/tools/converter', titleKey: 'tools.converter.title', descKey: 'tools.converter.desc', icon: 'kg/lb', testID: 'converter' },
  { path: '/tools/attempts', titleKey: 'tools.attempts.title', descKey: 'tools.attempts.desc', icon: '1st', testID: 'attempts' },
]

export function ToolsView() {
  const colors = useThemeColors()

  return (
    <ScrollView
      testID="tools-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      {TOOLS.map(tool => (
        <Pressable
          key={tool.testID}
          accessibilityRole="button"
          testID={`tools-link-${tool.testID}`}
          onPress={() => router.push(tool.path)}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: colors.bgSurface,
              borderColor: colors.borderSubtle,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <View style={styles.cardHeader}>
            <View style={[styles.iconBadge, { backgroundColor: colors.accentBlueDim }]}>
              <Text style={[styles.iconGlyph, { color: colors.accent }]}>{tool.icon}</Text>
            </View>
            <View style={styles.cardHeading}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{t(tool.titleKey)}</Text>
              <Text style={[styles.cardDesc, { color: colors.textSecondary }]}>{t(tool.descKey)}</Text>
            </View>
          </View>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardCta, { color: colors.accent }]}>{t('tools.openTool')}</Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 48,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    minWidth: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  iconGlyph: {
    fontSize: 13,
    fontWeight: '800',
  },
  cardHeading: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 13,
    lineHeight: 18,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cardCta: {
    fontSize: 13,
    fontWeight: '600',
  },
})
