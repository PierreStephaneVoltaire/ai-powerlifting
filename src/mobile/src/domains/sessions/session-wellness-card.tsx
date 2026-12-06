import type { SessionWellness } from '@powerlifting/types'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'

const WELLNESS_FIELDS: {
  key: keyof Omit<SessionWellness, 'recorded_at'>
  labelKey: StringKey
}[] = [
  { key: 'sleep', labelKey: 'sessions.wellnessSleep' },
  { key: 'soreness', labelKey: 'sessions.wellnessSoreness' },
  { key: 'mood', labelKey: 'sessions.wellnessMood' },
  { key: 'stress', labelKey: 'sessions.wellnessStress' },
  { key: 'energy', labelKey: 'sessions.wellnessEnergy' },
]

const WELLNESS_MODES: { value: boolean; labelKey: StringKey }[] = [
  { value: false, labelKey: 'sessions.wellnessSkip' },
  { value: true, labelKey: 'sessions.wellnessRecord' },
]

export interface SessionWellnessCardProps {
  wellness: SessionWellness | undefined
  disabled: boolean
  onToggle: (enabled: boolean) => void
  onScoreChange: (field: keyof Omit<SessionWellness, 'recorded_at'>, value: number) => void
}

export function SessionWellnessCard({ wellness, disabled, onToggle, onScoreChange }: SessionWellnessCardProps) {
  const colors = useThemeColors()

  return (
    <View
      testID="session-wellness-card"
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.wellness')}</Text>
        <View style={[styles.modeSwitcher, { backgroundColor: colors.bgElevated }]}>
          {WELLNESS_MODES.map(option => {
            const active = Boolean(wellness) === option.value
            return (
              <Pressable
                key={String(option.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`session-wellness-${option.value ? 'record' : 'skip'}`}
                disabled={disabled}
                onPress={() => onToggle(option.value)}
                style={({ pressed }) => [
                  styles.modeSegment,
                  {
                    backgroundColor: active ? colors.accent : 'transparent',
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  {t(option.labelKey)}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      {wellness ? (
        <View style={styles.fields}>
          {WELLNESS_FIELDS.map(field => (
            <View key={field.key} style={styles.fieldRow} testID={`session-wellness-row-${field.key}`}>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t(field.labelKey)}</Text>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t(field.labelKey)} -`}
                  testID={`session-wellness-${field.key}-decrement`}
                  disabled={disabled || wellness[field.key] <= 1}
                  onPress={() => onScoreChange(field.key, wellness[field.key] - 1)}
                  style={({ pressed }) => [
                    styles.stepperButton,
                    {
                      backgroundColor: colors.bgElevated,
                      opacity: disabled || wellness[field.key] <= 1 ? 0.4 : pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }}>−</Text>
                </Pressable>
                <Text style={[styles.scoreValue, { color: colors.textPrimary }, tabularNums]}>
                  {`${wellness[field.key]}/5`}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t(field.labelKey)} +`}
                  testID={`session-wellness-${field.key}-increment`}
                  disabled={disabled || wellness[field.key] >= 5}
                  onPress={() => onScoreChange(field.key, wellness[field.key] + 1)}
                  style={({ pressed }) => [
                    styles.stepperButton,
                    {
                      backgroundColor: colors.bgElevated,
                      opacity: disabled || wellness[field.key] >= 5 ? 0.4 : pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }}>+</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('sessions.wellnessNone')}</Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    flex: 1,
  },
  modeSwitcher: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 2,
    gap: 2,
  },
  modeSegment: {
    minHeight: 30,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  fields: {
    gap: 8,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    flex: 1,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scoreValue: {
    fontSize: 14,
    fontWeight: '600',
    minWidth: 32,
    textAlign: 'center',
  },
})
