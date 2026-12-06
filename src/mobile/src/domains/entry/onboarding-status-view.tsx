import { StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { AppIcon } from '@/ui/app-icon'
import type { OnboardingStatus, Role } from '@powerlifting/types'

function stepLabel(step: OnboardingStatus['next_step']): string {
  switch (step) {
    case 'role': return t('onboarding.stepRole')
    case 'profile': return t('onboarding.stepProfile')
    case 'athlete_basics': return t('onboarding.stepAthleteBasics')
    case 'done': return t('onboarding.stepDone')
    default: return t('common.empty')
  }
}

function roleLabel(role: Role): string {
  switch (role) {
    case 'athlete': return t('onboarding.roleAthlete')
    case 'coach': return t('onboarding.roleCoach')
    case 'handler': return t('onboarding.roleHandler')
    default: return role
  }
}

export interface OnboardingStatusViewProps {
  testID?: string
}

export function OnboardingStatusView({ testID = 'onboarding-status-view' }: OnboardingStatusViewProps) {
  const colors = useThemeColors()
  const { onboarding, roles, activeRole } = useEntry()

  const checklist: { label: string; done: boolean }[] = [
    { label: t('onboarding.stepRole'), done: roles.length > 0 },
    { label: t('onboarding.stepProfile'), done: Boolean(onboarding?.state.profile_complete) },
    {
      label: t('onboarding.stepAthleteBasics'),
      done: Boolean(onboarding?.has_athlete_basics) || !roles.includes('athlete'),
    },
  ]

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>{t('onboarding.title')}</Text>
        {activeRole ? (
          <Text style={[styles.activeRole, { color: colors.textSecondary }]}>
            {t('onboarding.activeRole')}: {roleLabel(activeRole)}
          </Text>
        ) : null}
        <View style={styles.checklist}>
          {checklist.map((item, index) => (
            <View key={index} style={styles.checkRow}>
              <AppIcon
                ios={item.done ? 'checkmark.circle.fill' : 'circle'}
                android={item.done ? 'check_circle' : 'radio_button_unchecked'}
                size={18}
                color={item.done ? colors.accent : colors.textMuted}
              />
              <Text style={[styles.checkLabel, { color: item.done ? colors.textPrimary : colors.textSecondary }]}>
                {item.label}
              </Text>
            </View>
          ))}
        </View>
        {onboarding && onboarding.next_step && onboarding.next_step !== 'done' ? (
          <Text style={[styles.nextStep, { color: colors.textSecondary }]}>
            {t('onboarding.nextStep')}: {stepLabel(onboarding.next_step)}
          </Text>
        ) : (
          <Text style={[styles.nextStep, { color: colors.accent }]}>{t('onboarding.complete')}</Text>
        )}
        <Text style={[styles.hint, { color: colors.textMuted }]}>{t('onboarding.finishInBrowser')}</Text>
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
    padding: 18,
    gap: 12,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
  },
  activeRole: {
    fontSize: 15,
    lineHeight: 20,
  },
  checklist: {
    gap: 8,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkLabel: {
    fontSize: 15,
    lineHeight: 21,
    flexShrink: 1,
  },
  nextStep: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
})