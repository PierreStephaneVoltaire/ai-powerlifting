import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { BottomSheet } from '@expo/ui'
import { toDisplayWeight, type WeightUnit } from '@/lib/units'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { SurfaceCard } from '@/ui/surface-card'
import type { E1rmOutlier } from './e1rm-plausibility'

interface E1rmPlausibilitySheetProps {
  outliers: E1rmOutlier[]
  unit: WeightUnit
  onEdit: () => void
  onConfirm: () => void
}

function formatWeight(kg: number, unit: WeightUnit): string {
  const value = toDisplayWeight(kg, unit)
  return unit === 'lb' ? String(Number(value.toFixed(2))) : (Math.round(value * 10) / 10).toFixed(1)
}

export function E1rmPlausibilitySheet({
  outliers,
  unit,
  onEdit,
  onConfirm,
}: E1rmPlausibilitySheetProps) {
  const colors = useThemeColors()

  return (
    <BottomSheet
      isPresented={outliers.length > 0}
      onDismiss={onEdit}
      snapPoints={['half', 'full']}
      contentPadding={0}
      testID="e1rm-plausibility-sheet"
    >
      <View style={styles.container}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Check unusually high set</Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {outliers.length === 1
            ? 'This completed working set implies an e1RM more than 15% above your recent baseline or current max. Double-check units or typos before saving.'
            : `${outliers.length} completed working sets imply an e1RM more than 15% above your recent baseline or current max. Double-check units or typos before saving.`}
        </Text>

        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {outliers.map((item) => {
            const rpeLabel = item.rpeAssumed ? 'RPE 10 assumed' : `RPE ${item.rpe}`
            return (
              <SurfaceCard key={`${item.exerciseIndex}-${item.setIndex}`} style={styles.item}>
                <View style={styles.itemHeader}>
                  <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                    {item.exerciseName} — Set {item.setIndex + 1}
                  </Text>
                  <Text style={[styles.badge, { color: colors.fatigueMid }]}>
                    +{item.jumpPct.toFixed(1)}%
                  </Text>
                </View>
                <Text style={[styles.itemMeta, tabularNums, { color: colors.textPrimary }]}>
                  {formatWeight(item.weightKg, unit)} {unit} × {item.reps} @ {rpeLabel}
                </Text>
                <Text style={[styles.itemDetail, tabularNums, { color: colors.textSecondary }]}>
                  Implied e1RM: {formatWeight(item.impliedE1rmKg, unit)} {unit} · Reference max:{' '}
                  {formatWeight(item.referenceMaxKg, unit)} {unit}
                </Text>
              </SurfaceCard>
            )
          })}
        </ScrollView>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={onEdit}
            style={[styles.button, { borderColor: colors.borderSubtle, borderWidth: 1 }]}
            testID="e1rm-plausibility-edit"
          >
            <Text style={[styles.buttonText, { color: colors.textPrimary }]}>Edit set</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onConfirm}
            style={[styles.button, { backgroundColor: colors.accent }]}
            testID="e1rm-plausibility-confirm"
          >
            <Text style={[styles.buttonText, { color: colors.onAccent }]}>Confirm &amp; save</Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    padding: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  list: {
    maxHeight: 280,
  },
  listContent: {
    gap: 8,
  },
  item: {
    gap: 4,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  itemTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  badge: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemMeta: {
    fontSize: 14,
    fontWeight: '600',
  },
  itemDetail: {
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '600',
  },
})
