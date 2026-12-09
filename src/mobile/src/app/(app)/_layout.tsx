import { NativeTabs } from 'expo-router/native-tabs'
import { Platform, StyleSheet, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useOfflineMutationSync } from '@/domains/sessions/offline-sync'
import { useRestTimer } from '@/domains/sessions/rest-timer'
import { RestTimerAccessory, RestTimerFloatingBar } from '@/domains/sessions/rest-timer-bar'
import { canUseLiquidGlass } from '@/ui/glass-surface'

function AppRestAccessory() {
  const placement = NativeTabs.BottomAccessory.usePlacement()
  return <RestTimerAccessory placement={placement} />
}

export default function AppTabsLayout() {
  useOfflineMutationSync()
  const restActive = useRestTimer().status !== 'idle'
  const useNativeAccessory = restActive && Platform.OS === 'ios' && canUseLiquidGlass()
  const showFloatingBar = restActive && !useNativeAccessory
  return (
    <View style={styles.container}>
      <NativeTabs minimizeBehavior="onScrollDown">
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
        <NativeTabs.Trigger name="(more)" hidden>
          <NativeTabs.Trigger.Icon sf="ellipsis" md="more_horiz" />
          <NativeTabs.Trigger.Label>{t('nav.more')}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      {showFloatingBar ? (
        <View pointerEvents="box-none" style={styles.floatingOverlay}>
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
