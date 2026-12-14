import { NativeTabs } from 'expo-router/native-tabs'
import { usePathname } from 'expo-router'
import { Platform, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '@/i18n/strings'
import { useOfflineMutationSync } from '@/domains/sessions/offline-sync'
import { useRestTimer } from '@/domains/sessions/rest-timer'
import { RestTimerAccessory, RestTimerFloatingBar } from '@/domains/sessions/rest-timer-bar'
import { canUseLiquidGlass } from '@/ui/glass-surface'

function AppRestAccessory() {
  const placement = NativeTabs.BottomAccessory.usePlacement()
  return <RestTimerAccessory placement={placement} />
}

function isWorkoutRoute(pathname: string): boolean {
  return /^\/(session|list)\/[^/]+/.test(pathname)
}

export default function AppTabsLayout() {
  useOfflineMutationSync()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const restActive = useRestTimer().status !== 'idle'
  const useNativeAccessory = restActive && Platform.OS === 'ios' && canUseLiquidGlass()
  const showFloatingBar = restActive && !useNativeAccessory
  return (
    <View style={styles.container}>
      <NativeTabs minimizeBehavior="onScrollDown" hidden={isWorkoutRoute(pathname)}>
        {useNativeAccessory ? (
          <NativeTabs.BottomAccessory>
            <AppRestAccessory />
          </NativeTabs.BottomAccessory>
        ) : null}
        <NativeTabs.Trigger name="(dashboard)">
          <NativeTabs.Trigger.Icon
            sf={{ default: 'square.grid.2x2', selected: 'square.grid.2x2.fill' }}
            md="dashboard"
          />
          <NativeTabs.Trigger.Label>{t('nav.dashboard')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(sessions)">
          <NativeTabs.Trigger.Icon sf="calendar" md="event" />
          <NativeTabs.Trigger.Label>{t('nav.sessions')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(analysis)">
          <NativeTabs.Trigger.Icon sf="chart.bar.xaxis" md="insert_chart" />
          <NativeTabs.Trigger.Label>{t('nav.analysis')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(log)">
          <NativeTabs.Trigger.Icon sf="list.bullet" md="list" />
          <NativeTabs.Trigger.Label>{t('nav.log')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="(more)">
          <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
          <NativeTabs.Trigger.Label>{t('nav.more')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      {showFloatingBar ? (
        <View pointerEvents="box-none" style={[styles.floatingOverlay, { bottom: insets.bottom }]}>
          <RestTimerFloatingBar />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  floatingOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
})
