import { router, type Href } from 'expo-router'
import { ScrollView, StyleSheet, useColorScheme } from 'react-native'
import { Host, List, ListItem } from '@expo/ui'
import type { AndroidSymbol, SFSymbol } from 'expo-symbols'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'

interface ToolEntry {
  path: Href
  titleKey: StringKey
  descKey: StringKey
  ios: SFSymbol
  android: AndroidSymbol
  testID: string
}

const TOOLS: ToolEntry[] = [
  { path: '/tools/plate', titleKey: 'tools.plate.title', descKey: 'tools.plate.desc', ios: 'circle.grid.2x2', android: 'scale', testID: 'plate' },
  { path: '/tools/dots', titleKey: 'tools.dots.title', descKey: 'tools.dots.desc', ios: 'chart.pie', android: 'donut_small', testID: 'dots' },
  { path: '/tools/weight', titleKey: 'tools.weight.title', descKey: 'tools.weight.desc', ios: 'scalemass', android: 'monitor_weight', testID: 'weight' },
  { path: '/tools/percent', titleKey: 'tools.percent.title', descKey: 'tools.percent.desc', ios: 'percent', android: 'percent', testID: 'percent' },
  { path: '/tools/converter', titleKey: 'tools.converter.title', descKey: 'tools.converter.desc', ios: 'arrow.left.arrow.right', android: 'swap_horiz', testID: 'converter' },
  { path: '/tools/attempts', titleKey: 'tools.attempts.title', descKey: 'tools.attempts.desc', ios: 'flag.checkered', android: 'flag', testID: 'attempts' },
]

export function ToolsView() {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()

  return (
    <ScrollView
      testID="tools-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
        <List>
          {TOOLS.map(tool => (
            <ListItem
              key={tool.testID}
              testID={`tools-link-${tool.testID}`}
              supportingText={t(tool.descKey)}
              onPress={() => router.push(tool.path)}
            >
              <ListItem.Leading>
                <AppIcon ios={tool.ios} android={tool.android} size={20} color={colors.accent} />
              </ListItem.Leading>
              {t(tool.titleKey)}
            </ListItem>
          ))}
        </List>
      </Host>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    paddingVertical: 12,
  },
})
