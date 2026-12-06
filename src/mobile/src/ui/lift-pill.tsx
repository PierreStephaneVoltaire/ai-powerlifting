import { StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'

export type LiftPillLift = 'squat' | 'bench' | 'deadlift'

const LIFT_LABEL_KEYS: Record<LiftPillLift, 'publicProfile.squat' | 'publicProfile.bench' | 'publicProfile.deadlift'> = {
  squat: 'publicProfile.squat',
  bench: 'publicProfile.bench',
  deadlift: 'publicProfile.deadlift',
}

export interface LiftPillProps {
  lift: LiftPillLift
  metric?: string
  compact?: boolean
  testID?: string
}

export function LiftPill({ lift, metric, compact = false, testID }: LiftPillProps) {
  const colors = useThemeColors()
  const tint = lift === 'squat' ? colors.liftSquat : lift === 'bench' ? colors.liftBench : colors.liftDeadlift
  return (
    <View
      testID={testID}
      style={StyleSheet.flatten([
        styles.pill,
        { backgroundColor: colors.bgElevated, borderRadius: compact ? 8 : 999 },
      ])}
    >
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text style={[styles.label, { color: colors.textSecondary }]} numberOfLines={1}>
        {t(LIFT_LABEL_KEYS[lift])}
      </Text>
      {metric ? (
        <Text style={[styles.metric, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
          {metric}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  metric: {
    fontSize: 12,
    fontWeight: '700',
  },
})
