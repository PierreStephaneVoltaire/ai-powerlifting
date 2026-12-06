import { useMemo, useState } from 'react'
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { closestLbLoadout, getPlateLoadout, kgToLb, lbToKg, parseWeightInput } from './toolkit-calcs'

export interface PlateLoadoutViewProps {
  visible: boolean
  onClose: () => void
  initialTargetKg: number | null
}

function plateLabel(plateKg: number, unit: 'kg' | 'lb'): string {
  if (unit === 'lb') return String(kgToLb(plateKg))
  return String(plateKg)
}

function defaultBarText(unit: 'kg' | 'lb'): string {
  return unit === 'kg' ? '20' : '45'
}

export function PlateLoadoutView({ visible, onClose, initialTargetKg }: PlateLoadoutViewProps) {
  const colors = useThemeColors()
  const [targetText, setTargetText] = useState(() => (initialTargetKg != null ? String(initialTargetKg) : ''))
  const [barText, setBarText] = useState('20')
  const [unit, setUnit] = useState<'kg' | 'lb'>('kg')

  const switchUnit = (next: 'kg' | 'lb') => {
    if (next === unit) return
    const currentTarget = parseWeightInput(targetText)
    const currentBar = parseWeightInput(barText)
    setUnit(next)
    setBarText(defaultBarText(next))
    if (currentTarget != null && currentTarget > 0) {
      setTargetText(next === 'lb' ? String(kgToLb(currentTarget)) : String(Math.round(lbToKg(currentTarget) * 10) / 10))
    }
    if (currentBar != null && currentBar > 0) {
      setBarText(next === 'lb' ? String(kgToLb(currentBar)) : String(Math.round(lbToKg(currentBar) * 10) / 10))
    }
  }

  const result = useMemo(() => {
    const rawTarget = parseWeightInput(targetText)
    if (rawTarget == null || !Number.isFinite(rawTarget) || rawTarget <= 0) return null
    const rawBar = parseWeightInput(barText)
    const bar = Math.max(0, rawBar ?? 0)
    if (unit === 'kg') {
      const loadout = getPlateLoadout(rawTarget, bar)
      return {
        loadout,
        remainderDisplay: loadout.remainder,
      }
    }
    const lbLoadout = closestLbLoadout(lbToKg(rawTarget), lbToKg(bar))
    return {
      loadout: lbLoadout.loadout,
      remainderDisplay: kgToLb(Math.max(0, lbLoadout.loadout.remainder)),
    }
  }, [barText, targetText, unit])

  const summaryRows = useMemo(() => {
    if (!result) return []
    const counts = new Map<number, number>()
    for (const plate of result.loadout.plates) {
      counts.set(plate, (counts.get(plate) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([plate, count]) => ({ plate, count }))
  }, [result])

  const formatWeight = (kg: number): string =>
    unit === 'lb' ? String(kgToLb(kg)) : String(Math.round(kg * 10) / 10)

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.backdropPress}
          onPress={onClose}
        />
        <View
          testID="plate-loadout-sheet"
          style={[styles.sheet, { backgroundColor: colors.bgSurface }]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {t('sessions.toolkitTitle')}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="plate-loadout-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <View style={styles.unitRow}>
              {(['kg', 'lb'] as const).map(option => {
                const active = unit === option
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`plate-loadout-unit-${option}`}
                    onPress={() => switchUnit(option)}
                    style={({ pressed }) => [
                      styles.unitSegment,
                      {
                        backgroundColor: active ? colors.accent : colors.bgElevated,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                      {option}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <View style={styles.inputRow}>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  {t('sessions.toolkitTargetWeight')}
                </Text>
                <TextInput
                  value={targetText}
                  onChangeText={setTargetText}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  testID="plate-loadout-target"
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                  {t('sessions.toolkitBarWeight')}
                </Text>
                <TextInput
                  value={barText}
                  onChangeText={setBarText}
                  keyboardType="decimal-pad"
                  placeholder={defaultBarText(unit)}
                  placeholderTextColor={colors.textMuted}
                  testID="plate-loadout-bar"
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
                />
              </View>
            </View>

            {!result ? (
              <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                {t('sessions.toolkitEnterTarget')}
              </Text>
            ) : (
              <View style={styles.results}>
                <View style={styles.summaryRow}>
                  <View style={styles.summaryCell}>
                    <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                      {t('sessions.toolkitAchievable')}
                    </Text>
                    <Text
                      testID="plate-loadout-achievable"
                      style={[styles.summaryValue, { color: result.loadout.achievable ? colors.accent : colors.destructive }]}
                    >
                      {result.loadout.achievable ? t('sessions.toolkitYes') : t('sessions.toolkitNo')}
                    </Text>
                  </View>
                  <View style={styles.summaryCell}>
                    <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                      {t('sessions.toolkitTotal')}
                    </Text>
                    <Text testID="plate-loadout-total" style={[styles.summaryValue, { color: colors.textPrimary }, tabularNums]}>
                      {`${formatWeight(result.loadout.totalKg)} ${unit}`}
                    </Text>
                  </View>
                  <View style={styles.summaryCell}>
                    <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                      {t('sessions.toolkitPerSide')}
                    </Text>
                    <Text style={[styles.summaryValue, { color: colors.textPrimary }, tabularNums]}>
                      {`${formatWeight(result.loadout.perSideKg)} ${unit}`}
                    </Text>
                  </View>
                </View>

                <View
                  testID="plate-loadout-plates"
                  style={[styles.platesCard, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}
                >
                  <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                    {t('sessions.toolkitPlatesPerSide')}
                  </Text>
                  {summaryRows.length === 0 ? (
                    <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                      {t('sessions.toolkitNoPlates')}
                    </Text>
                  ) : (
                    summaryRows.map(row => (
                      <View key={row.plate} style={styles.plateRow}>
                        <Text style={[styles.plateCount, { color: colors.textPrimary }, tabularNums]}>
                          {`${row.count}× ${plateLabel(row.plate, unit)}`}
                        </Text>
                        <Text style={[styles.plateUnit, { color: colors.textSecondary }, tabularNums]}>
                          {unit}
                        </Text>
                      </View>
                    ))
                  )}
                  <View style={[styles.remainderRow, { borderTopColor: colors.borderSubtle }]}>
                    <Text
                      style={[
                        styles.remainderText,
                        { color: result.loadout.achievable ? colors.textSecondary : colors.destructive },
                        tabularNums,
                      ]}
                    >
                      {`${t('sessions.toolkitRemainder')}: ${result.remainderDisplay.toFixed(2)} ${unit}`}
                    </Text>
                  </View>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  backdropPress: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 14,
    maxHeight: '85%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  closeButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  sheetBody: {
    padding: 16,
    paddingTop: 4,
    gap: 14,
    paddingBottom: 34,
  },
  unitRow: {
    flexDirection: 'row',
    gap: 6,
  },
  unitSegment: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputGroup: {
    flex: 1,
    gap: 4,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  results: {
    gap: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryCell: {
    flex: 1,
    borderRadius: 12,
    padding: 10,
    gap: 2,
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  summaryValue: {
    fontSize: 17,
    fontWeight: '700',
  },
  platesCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  plateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 28,
  },
  plateCount: {
    fontSize: 15,
    fontWeight: '600',
  },
  plateUnit: {
    fontSize: 13,
  },
  remainderRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  remainderText: {
    fontSize: 13,
    fontWeight: '600',
  },
})
