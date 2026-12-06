import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { kgToLb, lbToKg, parseWeightInput } from '@/domains/sessions/toolkit-calcs'
import { HIGHLIGHT_PERCENTS, buildPercentTable } from './tools-calc'
import { CardTitle, FieldLabel, SectionLabel, ToolCard, ToolInput } from './tools-ui'

type PercentUnit = 'kg' | 'lb'

const QUICK_ROWS = [50, 70, 85, 100] as const

export function PercentToolView() {
  const colors = useThemeColors()
  const [unit, setUnit] = useState<PercentUnit>('kg')
  const [squatText, setSquatText] = useState('')
  const [benchText, setBenchText] = useState('')
  const [deadliftText, setDeadliftText] = useState('')

  const toKg = (text: string): number => {
    const value = parseWeightInput(text)
    if (value == null || !Number.isFinite(value) || value <= 0) return 0
    return unit === 'lb' ? lbToKg(value) : value
  }

  const squatKg = toKg(squatText)
  const benchKg = toKg(benchText)
  const deadliftKg = toKg(deadliftText)
  const hasMaxes = squatKg > 0 || benchKg > 0 || deadliftKg > 0

  const rows = useMemo(
    () => (hasMaxes ? buildPercentTable(squatKg, benchKg, deadliftKg) : []),
    [benchKg, deadliftKg, hasMaxes, squatKg],
  )

  const format = (kg: number): string =>
    unit === 'lb' ? String(kgToLb(kg)) : String(Math.round(kg * 10) / 10)

  return (
    <ScrollView
      testID="tools-percent-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ToolCard testID="percent-inputs-card">
        <CardTitle>{t('tools.percent.title')}</CardTitle>
        <View style={styles.unitRow}>
          {(['kg', 'lb'] as PercentUnit[]).map(option => {
            const active = unit === option
            return (
              <View key={option} style={[styles.unitChip, { backgroundColor: active ? colors.accent : colors.bgElevated }]}>
                <Text
                  accessibilityRole="button"
                  style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}
                  onPress={() => setUnit(option)}
                >
                  {option}
                </Text>
              </View>
            )
          })}
        </View>
        <FieldLabel>{t('tools.percent.squat', { unit })}</FieldLabel>
        <ToolInput value={squatText} onChangeText={setSquatText} placeholder="0" testID="percent-squat" />
        <FieldLabel>{t('tools.percent.bench', { unit })}</FieldLabel>
        <ToolInput value={benchText} onChangeText={setBenchText} placeholder="0" testID="percent-bench" />
        <FieldLabel>{t('tools.percent.deadlift', { unit })}</FieldLabel>
        <ToolInput value={deadliftText} onChangeText={setDeadliftText} placeholder="0" testID="percent-deadlift" />
      </ToolCard>

      {!hasMaxes ? (
        <ToolCard testID="percent-empty-card">
          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('tools.percent.enterMaxes')}</Text>
        </ToolCard>
      ) : (
        <ToolCard testID="percent-table-card" style={styles.tableCard}>
          <View style={styles.headerRow}>
            <Text style={[styles.headerCell, { color: colors.textMuted, flex: 0.7 }]}>{t('tools.percent.pctColumn')}</Text>
            <Text style={[styles.headerCell, { color: colors.textMuted, flex: 1, textAlign: 'right' }]}>
              {t('tools.percent.squatColumn')}
            </Text>
            <Text style={[styles.headerCell, { color: colors.textMuted, flex: 1, textAlign: 'right' }]}>
              {t('tools.percent.benchColumn')}
            </Text>
            <Text style={[styles.headerCell, { color: colors.textMuted, flex: 1, textAlign: 'right' }]}>
              {t('tools.percent.deadliftColumn')}
            </Text>
            <Text style={[styles.headerCell, { color: colors.textMuted, flex: 1, textAlign: 'right' }]}>
              {t('tools.percent.totalColumn')}
            </Text>
          </View>
          {rows.map(row => {
            const highlight = HIGHLIGHT_PERCENTS.includes(row.pct)
            const isMax = row.pct === 100
            return (
              <View
                key={row.pct}
                testID={`percent-row-${row.pct}`}
                style={[
                  styles.tableRow,
                  isMax ? { backgroundColor: colors.accentBlueDim } : null,
                ]}
              >
                <Text
                  style={[
                    styles.tableCell,
                    { color: highlight ? colors.accent : colors.textSecondary, flex: 0.7, fontWeight: highlight ? '700' : '600' },
                    tabularNums,
                  ]}
                >
                  {`${row.pct}%`}
                </Text>
                <Text style={[styles.tableCell, { color: colors.textPrimary, flex: 1, textAlign: 'right' }, tabularNums]}>
                  {format(row.squat)}
                </Text>
                <Text style={[styles.tableCell, { color: colors.textPrimary, flex: 1, textAlign: 'right' }, tabularNums]}>
                  {format(row.bench)}
                </Text>
                <Text style={[styles.tableCell, { color: colors.textPrimary, flex: 1, textAlign: 'right' }, tabularNums]}>
                  {format(row.deadlift)}
                </Text>
                <Text
                  style={[
                    styles.tableCell,
                    { color: isMax ? colors.accent : colors.textPrimary, flex: 1, textAlign: 'right', fontWeight: '700' },
                    tabularNums,
                  ]}
                >
                  {format(row.total)}
                </Text>
              </View>
            )
          })}
        </ToolCard>
      )}

      {hasMaxes ? (
        <ToolCard testID="percent-quick-card">
          <SectionLabel>{t('tools.percent.quickTitle')}</SectionLabel>
          <View style={styles.quickRow}>
            {QUICK_ROWS.map(pct => {
              const row = rows.find(item => item.pct === pct)
              if (!row) return null
              return (
                <View key={pct} style={[styles.quickCell, { backgroundColor: colors.bgElevated }]}>
                  <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '700' }}>{`${pct}%`}</Text>
                  <Text style={[{ color: colors.textPrimary, fontSize: 14, fontWeight: '700' }, tabularNums]}>
                    {format(row.total)}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 10 }}>{t('tools.percent.totalShort')}</Text>
                </View>
              )
            })}
          </View>
        </ToolCard>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 48,
  },
  unitRow: {
    flexDirection: 'row',
    gap: 6,
  },
  unitChip: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  tableCard: {
    padding: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 4,
  },
  headerCell: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 32,
    borderRadius: 8,
    paddingHorizontal: 6,
    gap: 4,
  },
  tableCell: {
    fontSize: 13,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickCell: {
    flex: 1,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    gap: 2,
  },
})
