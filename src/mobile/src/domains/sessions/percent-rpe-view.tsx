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
import { buildPercentRows, buildRpeRows, kgToLb, parseWeightInput, type RpeTable } from './toolkit-calcs'

export interface PercentRpeViewProps {
  visible: boolean
  onClose: () => void
  e1rmKg: number | null
  reps: number | null
  table?: RpeTable
}

const REP_CHOICES = [1, 3, 5, 8, 10] as const

function formatKg(kg: number): string {
  return String(Math.round(kg * 10) / 10)
}

function formatLb(kg: number): string {
  return String(kgToLb(kg))
}

export function PercentRpeView({ visible, onClose, e1rmKg, reps, table = 'rts' }: PercentRpeViewProps) {
  const colors = useThemeColors()
  const [showLb, setShowLb] = useState(false)
  const [repsText, setRepsText] = useState(() => (reps != null ? String(reps) : ''))

  const parsedReps = parseWeightInput(repsText)
  const selectedReps = parsedReps != null && Number.isInteger(parsedReps) && parsedReps >= 1 && parsedReps <= 10 ? parsedReps : null

  const percentRows = useMemo(
    () => (e1rmKg != null && e1rmKg > 0 ? buildPercentRows(e1rmKg) : []),
    [e1rmKg],
  )

  const rpeRows = useMemo(
    () => (e1rmKg != null && e1rmKg > 0 && selectedReps != null ? buildRpeRows(selectedReps, e1rmKg, table) : []),
    [e1rmKg, selectedReps, table],
  )

  const weightText = (kg: number): string =>
    showLb ? `${formatKg(kg)} kg · ${formatLb(kg)} lb` : `${formatKg(kg)} kg`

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
          testID="percent-rpe-sheet"
          style={[styles.sheet, { backgroundColor: colors.bgSurface }]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {t('sessions.toolkitPercentRpe')}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="percent-rpe-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {e1rmKg == null || e1rmKg <= 0 ? (
              <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                {t('sessions.toolkitNoE1rm')}
              </Text>
            ) : (
              <>
                <View style={styles.e1rmCard}>
                  <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                    {t('sessions.toolkitEstimated1rm')}
                  </Text>
                  <Text testID="percent-rpe-e1rm" style={[styles.e1rmValue, { color: colors.textPrimary }, tabularNums]}>
                    {weightText(e1rmKg)}
                  </Text>
                </View>

                <View style={styles.unitRow}>
                  {([false, true] as const).map(withLb => {
                    const active = showLb === withLb
                    return (
                      <Pressable
                        key={String(withLb)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        testID={`percent-rpe-unit-${withLb ? 'kg-lb' : 'kg'}`}
                        onPress={() => setShowLb(withLb)}
                        style={({ pressed }) => [
                          styles.unitSegment,
                          {
                            backgroundColor: active ? colors.accent : colors.bgElevated,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                          {withLb ? 'kg + lb' : 'kg'}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>

                <View style={[styles.tableCard, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                  <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                    {t('sessions.toolkitPercentRows')}
                  </Text>
                  {percentRows.map(row => (
                    <View key={row.pct} style={styles.tableRow} testID={`percent-row-${row.pct}`}>
                      <Text style={[styles.tableRowPrimary, { color: colors.textPrimary }, tabularNums]}>
                        {`${row.pct}%`}
                      </Text>
                      <Text style={[styles.tableRowSecondary, { color: colors.textSecondary }, tabularNums]}>
                        {weightText(row.weightKg)}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={styles.repsBlock}>
                  <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                    {t('sessions.toolkitRpeForReps')}
                  </Text>
                  <TextInput
                    value={repsText}
                    onChangeText={setRepsText}
                    keyboardType="number-pad"
                    placeholder="3"
                    placeholderTextColor={colors.textMuted}
                    testID="percent-rpe-reps"
                    style={[styles.repsInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
                  />
                  <View style={styles.repsChips}>
                    {REP_CHOICES.map(choice => {
                      const active = selectedReps === choice
                      return (
                        <Pressable
                          key={choice}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          testID={`percent-rpe-reps-${choice}`}
                          onPress={() => setRepsText(String(choice))}
                          style={({ pressed }) => [
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accent : colors.bgElevated,
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                            {choice}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                </View>

                {selectedReps == null ? (
                  <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                    {t('sessions.toolkitPickReps')}
                  </Text>
                ) : (
                  <View style={[styles.tableCard, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
                    <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                      {`${t('sessions.toolkitRpeRows')} · ${selectedReps}`}
                    </Text>
                    <View style={styles.rpeHeader}>
                      <Text style={[styles.rpeHeaderCell, styles.rpeColRpe, { color: colors.textMuted }]}>
                        RPE
                      </Text>
                      <Text style={[styles.rpeHeaderCell, styles.rpeColPct, { color: colors.textMuted }]}>
                        %
                      </Text>
                      <Text style={[styles.rpeHeaderCell, styles.rpeColWeight, { color: colors.textMuted }]}>
                        {showLb ? 'kg / lb' : 'kg'}
                      </Text>
                    </View>
                    {rpeRows.map(row => (
                      <View key={row.rpe} style={styles.rpeRow} testID={`rpe-row-${row.rpe}`}>
                        <Text style={[styles.rpeColRpe, styles.rpeCell, { color: colors.textPrimary }, tabularNums]}>
                          {row.rpe.toFixed(1)}
                        </Text>
                        <Text style={[styles.rpeColPct, styles.rpeCell, { color: colors.textSecondary }, tabularNums]}>
                          {`${(row.pct * 100).toFixed(1)}%`}
                        </Text>
                        <Text style={[styles.rpeColWeight, styles.rpeCell, { color: colors.textSecondary }, tabularNums]}>
                          {weightText(row.weightKg)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </>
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
  e1rmCard: {
    borderRadius: 12,
    padding: 12,
    gap: 2,
  },
  e1rmValue: {
    fontSize: 24,
    fontWeight: '700',
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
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
  tableCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 6,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingBottom: 4,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 30,
  },
  tableRowPrimary: {
    fontSize: 15,
    fontWeight: '600',
  },
  tableRowSecondary: {
    fontSize: 14,
  },
  repsBlock: {
    gap: 8,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  repsInput: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  repsChips: {
    flexDirection: 'row',
    gap: 6,
  },
  chip: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  rpeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 26,
  },
  rpeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 30,
  },
  rpeHeaderCell: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  rpeCell: {
    fontSize: 14,
  },
  rpeColRpe: {
    flex: 0.7,
  },
  rpeColPct: {
    flex: 0.9,
    textAlign: 'right',
  },
  rpeColWeight: {
    flex: 1.6,
    textAlign: 'right',
  },
})
