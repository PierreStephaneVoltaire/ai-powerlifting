import { StyleSheet, Text, View } from 'react-native'
import { EntryGate } from '@/domains/entry/entry-gate'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { useEntry } from '@/domains/entry'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { t } from '@/i18n/strings'
import type { Role } from '@powerlifting/types'

function roleLabel(role: Role): string {
  if (role === 'athlete') return t('onboarding.roleAthlete')
  if (role === 'coach') return t('onboarding.roleCoach')
  return t('onboarding.roleHandler')
}

function DashboardBody() {
  const colors = useThemeColors()
  const { activeRole, viewingOther, access } = useEntry()

  return (
    <View testID="dashboard-view" style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>{t('nav.dashboard')}</Text>
        {viewingOther && access?.athlete_display_name ? (
          <Text style={[styles.context, { color: colors.textSecondary }, tabularNums]}>
            {access.athlete_display_name}
          </Text>
        ) : null}
        {activeRole ? (
          <Text style={[styles.context, { color: colors.textSecondary }]}>{t('dashboard.activeRole')}: {roleLabel(activeRole)}</Text>
        ) : null}
        <Text style={[styles.empty, { color: colors.textSecondary }]}>{t('common.empty')}</Text>
      </View>
    </View>
  )
}

export default function DashboardScreen() {
  return (
    <EntryGate>
      <DashboardBody />
    </EntryGate>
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
    marginTop: 8,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
  },
  context: {
    fontSize: 15,
    lineHeight: 21,
  },
  empty: {
    fontSize: 15,
    lineHeight: 21,
  },
})