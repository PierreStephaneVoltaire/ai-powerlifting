import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import type { AssistantProgress as ProgressData } from './api'

export interface AssistantProgressProps {
  progress?: ProgressData | null
  running?: boolean
  activity?: string
  testID?: string
}

export function AssistantProgress({ progress, running = false, activity, testID = 'assistant-progress' }: AssistantProgressProps) {
  const colors = useThemeColors()
  const [open, setOpen] = useState(true)

  if (!running && !progress?.text) return null

  const stage = running ? (progress?.stage || activity || t('assistant.working')) : t('assistant.thinking')

  return (
    <View style={styles.container} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        testID={`${testID}-toggle`}
        onPress={() => setOpen(value => !value)}
        style={styles.header}
      >
        {running ? <ActivityIndicator size="small" color={colors.accent} /> : null}
        <Text style={[styles.stage, { color: colors.textSecondary }]} numberOfLines={1}>{stage}</Text>
      </Pressable>
      {open && progress?.text ? (
        <View style={[styles.body, { backgroundColor: colors.bgElevated }]}>
          <Text style={[styles.text, { color: colors.textSecondary }]}>{progress.text}</Text>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stage: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  body: {
    borderRadius: 10,
    padding: 10,
    maxHeight: 140,
  },
  text: {
    fontSize: 12,
    lineHeight: 17,
  },
})
