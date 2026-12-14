import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import {
  closestLbLoadout,
  getPlateLoadout,
  kgToLb,
  lbToKg,
  parseWeightInput,
} from '@/domains/sessions/toolkit-calcs'
import { normalizePlateInventory, plateColor, plateSummaryRows, resolvePlateInventory } from './tools-calc'
import { PlateInventoryEditor } from './plate-inventory-editor'
import { CollapsibleSection } from '@/ui/collapsible-section'
import { FieldLabel, HintText, SectionLabel, Segmented, StatCell, StatRow, ToolCard, ToolInput } from './tools-ui'

type PlateUnit = 'kg' | 'lb'
type BarPreset = 'standard' | 'womens' | 'deadlift' | 'custom'

const BAR_PRESET_KG: Record<Exclude<BarPreset, 'custom'>, number> = {
  standard: 20,
  womens: 15,
  deadlift: 25,
}

export function PlateToolView() {
  const colors = useThemeColors()
  const [unit, setUnit] = useState<PlateUnit>('kg')
  const [targetText, setTargetText] = useState('')
  const [barPreset, setBarPreset] = useState<BarPreset>('standard')
  const [customBarText, setCustomBarText] = useState('20')
  const [inventoryKg, setInventoryKg] = useState<number[]>([])
  const [inventoryLb, setInventoryLb] = useState<number[]>([])
  const [inventoryOpen, setInventoryOpen] = useState(false)

  const switchUnit = (next: PlateUnit) => {
    if (next === unit) return
    const currentTarget = parseWeightInput(targetText)
    const currentBar = parseWeightInput(customBarText)
    setUnit(next)
    if (currentTarget != null && currentTarget > 0) {
      setTargetText(
        next === 'lb'
          ? String(kgToLb(currentTarget))
          : String(Math.round(lbToKg(currentTarget) * 10) / 10),
      )
    }
    if (currentBar != null && currentBar > 0) {
      setCustomBarText(
        next === 'lb'
          ? String(kgToLb(currentBar))
          : String(Math.round(lbToKg(currentBar) * 10) / 10),
      )
    }
  }

  const barKg = useMemo(() => {
    if (barPreset !== 'custom') return BAR_PRESET_KG[barPreset]
    const parsed = parseWeightInput(customBarText)
    if (parsed == null || parsed <= 0) return 0
    return unit === 'lb' ? lbToKg(parsed) : parsed
  }, [barPreset, customBarText, unit])

  const inventory = useMemo(
    () => resolvePlateInventory(unit, unit === 'kg' ? inventoryKg : inventoryLb),
    [inventoryKg, inventoryLb, unit],
  )

  const result = useMemo(() => {
    const rawTarget = parseWeightInput(targetText)
    if (rawTarget == null || !Number.isFinite(rawTarget) || rawTarget <= 0) return null
    if (unit === 'kg') {
      return {
        loadout: getPlateLoadout(rawTarget, barKg, inventory),
        targetKg: rawTarget,
        remainderDisplay: Math.max(0, 0),
      }
    }
    const targetKgValue = lbToKg(rawTarget)
    const lbResult = closestLbLoadout(targetKgValue, barKg, inventory)
    return {
      loadout: lbResult.loadout,
      targetKg: targetKgValue,
      remainderDisplay: kgToLb(Math.max(0, lbResult.loadout.remainder)),
    }
  }, [barKg, inventory, targetText, unit])

  const comparison = useMemo(() => {
    if (!result) return null
    if (unit === 'kg') {
      return closestLbLoadout(result.targetKg, barKg, resolvePlateInventory('lb', inventoryLb))
    }
    return closestLbLoadout(result.targetKg, barKg, resolvePlateInventory('kg', inventoryKg))
  }, [barKg, inventoryKg, inventoryLb, result, unit])

  const summaryRows = useMemo(
    () => (result ? plateSummaryRows(result.loadout.plates) : []),
    [result],
  )

  const formatWeight = (kg: number): string =>
    unit === 'lb' ? String(kgToLb(kg)) : String(Math.round(kg * 10) / 10)

  const plateLabel = (plateKg: number): string =>
    unit === 'lb' ? String(kgToLb(plateKg)) : String(plateKg)

  const remainderText = result
    ? unit === 'kg'
      ? Math.max(0, result.loadout.remainder).toFixed(2)
      : result.remainderDisplay.toFixed(2)
    : '0.00'

  return (
    <ScrollView
      testID="tools-plate-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ToolCard testID="plate-inputs-card">
        <Segmented
          options={[
            { value: 'kg' as PlateUnit, label: t('tools.unitKg') },
            { value: 'lb' as PlateUnit, label: t('tools.unitLb') },
          ]}
          value={unit}
          onChange={switchUnit}
          testIDPrefix="plate-unit"
        />
        <FieldLabel>{t('tools.plate.targetWeight')}</FieldLabel>
        <ToolInput value={targetText} onChangeText={setTargetText} placeholder="0" testID="plate-target-weight" />
        <FieldLabel>{t('tools.plate.barWeight')}</FieldLabel>
        <Segmented
          options={(unit === 'kg'
            ? [
              { value: 'standard' as BarPreset, label: '20' },
              { value: 'womens' as BarPreset, label: '15' },
              { value: 'deadlift' as BarPreset, label: '25' },
            ]
            : [
              { value: 'standard' as BarPreset, label: '45' },
              { value: 'womens' as BarPreset, label: '35' },
              { value: 'deadlift' as BarPreset, label: '55' },
            ]
          ).concat([{ value: 'custom' as BarPreset, label: t('tools.plate.barCustom') }])}
          value={barPreset}
          onChange={setBarPreset}
          testIDPrefix="plate-bar-preset"
        />
        {barPreset === 'custom' ? (
          <ToolInput
            value={customBarText}
            onChangeText={setCustomBarText}
            placeholder={unit === 'kg' ? '20' : '45'}
            testID="plate-custom-bar"
          />
        ) : (
          <HintText>
            {t('tools.plate.barValueHint', {
              value: unit === 'kg'
                ? String(BAR_PRESET_KG[barPreset])
                : String(kgToLb(BAR_PRESET_KG[barPreset])),
              unit,
            })}
          </HintText>
        )}
      </ToolCard>

      <CollapsibleSection label={t('tools.plate.inventoryTitle')} isOpen={inventoryOpen} onOpenChange={setInventoryOpen}>
        <PlateInventoryEditor
          unit={unit}
          plates={unit === 'kg' ? inventoryKg : inventoryLb}
          onChange={plates => {
            const normalized = normalizePlateInventory(plates)
            if (unit === 'kg') setInventoryKg(normalized)
            else setInventoryLb(normalized)
          }}
        />
      </CollapsibleSection>

      {!result ? (
        <ToolCard testID="plate-empty-card">
          <HintText>{t('tools.plate.enterTarget')}</HintText>
        </ToolCard>
      ) : (
        <ToolCard testID="plate-results-card">
          <StatRow>
            <StatCell
              label={t('tools.plate.target')}
              value={`${formatWeight(result.targetKg)} ${unit}`}
              testID="plate-target-display"
            />
            <StatCell
              label={t('tools.plate.achievableTotal')}
              value={`${formatWeight(result.loadout.totalKg)} ${unit}`}
              valueColor={result.loadout.achievable ? colors.accent : colors.destructive}
              testID="plate-achievable-total"
            />
          </StatRow>

          {!result.loadout.achievable ? (
            <Text testID="plate-unachievable" style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>
              {t('tools.plate.unachievable', { remainder: remainderText, unit })}
            </Text>
          ) : null}

          <View style={styles.plateVisual} testID="plate-visual">
            <View style={styles.plateSide}>
              {[...result.loadout.plates].reverse().map((plate, index) => (
                <View
                  key={`left-${index}-${plate}`}
                  style={[
                    styles.plateDisc,
                    {
                      width: Math.min(34 + plate * 2, 64),
                      height: Math.min(22 + plate, 44),
                      backgroundColor: plateColor(plate, unit),
                      borderColor: plate >= 5 ? 'transparent' : colors.borderSubtle,
                    },
                  ]}
                >
                  <Text style={[styles.plateDiscText, { color: plate >= 5 ? '#ffffff' : '#111827' }]}>
                    {plateLabel(plate)}
                  </Text>
                </View>
              ))}
            </View>
            <View style={[styles.barSleeve, { backgroundColor: colors.borderSubtle }]} />
            <View style={styles.plateSide}>
              {result.loadout.plates.map((plate, index) => (
                <View
                  key={`right-${index}-${plate}`}
                  style={[
                    styles.plateDisc,
                    {
                      width: Math.min(34 + plate * 2, 64),
                      height: Math.min(22 + plate, 44),
                      backgroundColor: plateColor(plate, unit),
                      borderColor: plate >= 5 ? 'transparent' : colors.borderSubtle,
                    },
                  ]}
                >
                  <Text style={[styles.plateDiscText, { color: plate >= 5 ? '#ffffff' : '#111827' }]}>
                    {plateLabel(plate)}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View style={[styles.platesCard, { backgroundColor: colors.bgElevated }]}>
            <SectionLabel>{t('tools.plate.perSide')}</SectionLabel>
            {summaryRows.length === 0 ? (
              <HintText>{t('sessions.toolkitNoPlates')}</HintText>
            ) : (
              summaryRows.map(row => (
                <View key={row.plate} style={styles.plateRow} testID={`plate-row-${row.plate}`}>
                  <Text style={[styles.plateRowText, { color: colors.textPrimary }, tabularNums]}>
                    {t('tools.plate.plateCount', { count: row.count, plate: plateLabel(row.plate), unit })}
                  </Text>
                  <Text style={[styles.plateRowSub, { color: colors.textSecondary }, tabularNums]}>
                    {`${row.plate} kg · ${kgToLb(row.plate)} lb`}
                  </Text>
                </View>
              ))
            )}
            <View style={[styles.plateTotals, { borderTopColor: colors.borderSubtle }]}>
              <View style={styles.plateRow}>
                <Text style={[styles.plateRowText, { color: colors.textSecondary }]}>
                  {t('tools.plate.perSideTotal')}
                </Text>
                <Text style={[styles.plateRowSub, { color: colors.textPrimary }, tabularNums]}>
                  {`${formatWeight(result.loadout.perSideKg)} ${unit}`}
                </Text>
              </View>
              <View style={styles.plateRow}>
                <Text style={[styles.plateRowText, { color: colors.textSecondary }]}>
                  {t('tools.plate.barLine')}
                </Text>
                <Text style={[styles.plateRowSub, { color: colors.textPrimary }, tabularNums]}>
                  {`${formatWeight(barKg)} ${unit}`}
                </Text>
              </View>
              <View style={styles.plateRow}>
                <Text style={[styles.plateRowText, styles.plateRowStrong, { color: colors.textPrimary }]}>
                  {t('tools.plate.grandTotal')}
                </Text>
                <Text
                  testID="plate-grand-total"
                  style={[styles.plateRowSub, styles.plateRowStrong, { color: colors.accent }, tabularNums]}
                >
                  {`${formatWeight(result.loadout.totalKg)} ${unit}`}
                </Text>
              </View>
            </View>
          </View>

          {comparison ? (
            <View style={[styles.compareCard, { backgroundColor: colors.bgElevated }]} testID="plate-cross-comparison">
              <Text style={[styles.compareText, { color: colors.textSecondary }]}>
                {unit === 'kg'
                  ? t('tools.plate.withLbPlates', { value: formatWeight(comparison.achievedKg), unit })
                  : t('tools.plate.withKgPlates', { value: formatWeight(comparison.achievedKg), unit })}
              </Text>
              {Math.abs(comparison.deltaKg) > 0.1 ? (
                <Text style={[styles.compareText, { color: colors.accent }, tabularNums]}>
                  {t('tools.plate.deltaKg', {
                    delta: comparison.deltaKg > 0 ? `+${comparison.deltaKg}` : String(comparison.deltaKg),
                  })}
                </Text>
              ) : null}
            </View>
          ) : null}
        </ToolCard>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 48,
  },
  plateVisual: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 12,
  },
  plateSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  plateDisc: {
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plateDiscText: {
    fontSize: 11,
    fontWeight: '800',
  },
  barSleeve: {
    width: 10,
    height: 30,
    borderRadius: 3,
    marginHorizontal: 4,
  },
  platesCard: {
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  plateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 28,
  },
  plateRowText: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  plateRowStrong: {
    fontWeight: '800',
  },
  plateRowSub: {
    fontSize: 12,
    textAlign: 'right',
    marginLeft: 8,
  },
  plateTotals: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    marginTop: 4,
    gap: 2,
  },
  compareCard: {
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  compareText: {
    fontSize: 13,
    fontWeight: '600',
  },
})
