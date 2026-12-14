import { router } from 'expo-router'
import { StyleSheet, View, useColorScheme } from 'react-native'
import { Host, List, ListItem } from '@expo/ui'
import type { AndroidSymbol, SFSymbol } from 'expo-symbols'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { AppIcon } from '@/ui/app-icon'

interface LogItem {
  key: 'notes' | 'supplements' | 'biometrics' | 'videos'
  titleKey: StringKey
  descriptionKey: StringKey
  path: '/notes' | '/supplements' | '/biometrics' | '/videos'
  ios: SFSymbol
  android: AndroidSymbol
}

const LOG_ITEMS: LogItem[] = [
  {
    key: 'notes',
    titleKey: 'log.notesTitle',
    descriptionKey: 'log.notesDesc',
    path: '/notes',
    ios: 'note.text',
    android: 'description',
  },
  {
    key: 'supplements',
    titleKey: 'log.supplementsTitle',
    descriptionKey: 'log.supplementsDesc',
    path: '/supplements',
    ios: 'pills',
    android: 'medication',
  },
  {
    key: 'biometrics',
    titleKey: 'log.biometricsTitle',
    descriptionKey: 'log.biometricsDesc',
    path: '/biometrics',
    ios: 'waveform.path.ecg',
    android: 'monitor_heart',
  },
  {
    key: 'videos',
    titleKey: 'publicProfile.videos',
    descriptionKey: 'log.videosDesc',
    path: '/videos',
    ios: 'video',
    android: 'videocam',
  },
]

export interface LogViewProps {
  testID?: string
}

export function LogView({ testID = 'log-view' }: LogViewProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()

  return (
    <View
      testID={testID}
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
    >
      <View style={styles.header}>
        <ReadOnlyBanner />
      </View>
      <Host style={styles.listHost} colorScheme={colorScheme === 'dark' ? 'dark' : 'light'}>
        <List>
          {LOG_ITEMS.map(item => (
            <ListItem
              key={item.key}
              testID={`log-link-${item.key}`}
              supportingText={t(item.descriptionKey)}
              onPress={() => { router.push(item.path) }}
            >
              <ListItem.Leading>
                <AppIcon ios={item.ios} android={item.android} size={20} color={colors.accent} />
              </ListItem.Leading>
              {t(item.titleKey)}
            </ListItem>
          ))}
        </List>
      </Host>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    paddingVertical: 12,
  },
  listHost: {
    flex: 1,
  },
})
