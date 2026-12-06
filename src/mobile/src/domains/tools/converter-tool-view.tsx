import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { kgToLb, lbToKg, parseWeightInput } from '@/domains/sessions/toolkit-calcs'
import { buildConverterRows } from './tools-calc'
import { CardTitle, FieldLabel, HintText, SectionLabel, Segmented, ToolCard, ToolInput } from './tools-ui'

type ConversionMode = 'kg-to-lb' | 'lb-to-kg'

const KG_TO_LB_PRESETS = [20, 45, 60, 75, 90, 100, 120, 140, 160, 180, 200, 220, 250]
const LB_TO_KG_PRESETS = [45, 100, 135, 185, 205, 225, 275, 315, 365, 405, 455, 495, 585]

const KG_TO_LB_TABLE = [50, 75, 100, 125, 150, 200, 250]
const LB_TO_KG_TABLE = [135, 185, 225, 275, 315, 405, 495]

export function ConverterToolView() {
  const colors = useThemeColors()
  const [mode, setMode] = useState<ConversionMode>('kg-to-lb')
  const [inputText, setInputText] = useState('')

  const result = useMemo(() => {
    const value = parseWeightInput(inputText)
    if (value == null || !Number.isFinite(value) || value <= 0) return null
    if (mode === 'kg-to-lb') {
      return { from: `${value} kg`, to: `${kgToLb(value)} lb` }
    }
    return { from: `${value} lb`, to: `${Number(lbToKg(value).toFixed(3))} kg` }
  }, [inputText, mode])

  const presets = mode === 'kg-to-lb' ? KG_TO_LB_PRESETS : LB_TO_KG_PRESETS

  const tableRows = useMemo(
    () => buildConverterRows(mode === 'kg-to-lb' ? KG_TO_LB_TABLE : LB_TO_KG_TABLE, mode),
    [mode],
  )

  const sourceUnit = mode === 'kg-to-lb' ? 'kg' : 'lb'

  return (
    <ScrollView
      testID="tools-converter-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ToolCard testID="converter-input-card">
        <CardTitle>{t('tools.converter.title')}</CardTitle>
        <Segmented
          options={[
            { value: 'kg-to-lb' as ConversionMode, label: t('tools.converter.kgToLb') },
            { value: 'lb-to-kg' as ConversionMode, label: t('tools.converter.lbToKg') },
          ]}
          value={mode}
          onChange={next => {
            setMode(next)
            setInputText('')
          }}
          testIDPrefix="converter-mode"
        />
        <FieldLabel>{t('tools.converter.enter', { unit: sourceUnit })}</FieldLabel>
        <ToolInput
          value={inputText}
          onChangeText={setInputText}
          placeholder={mode === 'kg-to-lb' ? '100' : '225'}
          testID="converter-input"
        />
        {result ? (
          <View testID="converter-result" style={[styles.resultCard, { backgroundColor: colors.accentBlueDim }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
              {t('tools.converter.equals', { from: result.from })}
            </Text>
            <Text style={[styles.resultValue, { color: colors.accent }, tabularNums]}>{result.to}</Text>
          </View>
        ) : (
          <HintText>{t('tools.converter.enterValue')}</HintText>
        )}
      </ToolCard>

      <ToolCard testID="converter-presets-card">
        <SectionLabel>{t('tools.converter.quickReference')}</SectionLabel>
        <View style={styles.presetWrap}>
          {presets.map(value => (
            <Pressable
              key={value}
              accessibilityRole="button"
              testID={`converter-preset-${value}`}
              onPress={() => setInputText(String(value))}
              style={({ pressed }) => [
                styles.presetChip,
                { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={[{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }, tabularNums]}>
                {`${value} ${sourceUnit}`}
              </Text>
            </Pressable>
          ))}
        </View>
      </ToolCard>

      <ToolCard testID="converter-table-card">
        <SectionLabel>{t('tools.converter.commonConversions')}</SectionLabel>
        {tableRows.map(row => (
          <View key={row.input} style={styles.tableRow} testID={`converter-row-${row.input}`}>
            <Text style={[{ color: colors.textSecondary, fontSize: 13 }, tabularNums]}>
              {mode === 'kg-to-lb' ? `${row.input} kg = ${row.output} lb` : `${row.input} lb = ${row.output} kg`}
            </Text>
          </View>
        ))}
      </ToolCard>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 48,
  },
  resultCard: {
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    gap: 2,
  },
  resultValue: {
    fontSize: 26,
    fontWeight: '800',
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  tableRow: {
    minHeight: 28,
    justifyContent: 'center',
  },
})
