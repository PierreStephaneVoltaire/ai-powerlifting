import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import type { Sex } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { kgToLb, lbToKg, parseWeightInput } from '@/domains/sessions/toolkit-calcs'
import {
  WEIGHT_CLASS_SCENARIOS_KG,
  dotsAcrossWeightClasses,
  dotsFromLifts,
  dotsLevelIndex,
  totalForTargetDots,
} from './tools-calc'
import { CardTitle, FieldLabel, HintText, SectionLabel, Segmented, StatCell, StatRow, ToolCard, ToolInput } from './tools-ui'

type DotUnit = 'kg' | 'lb'

const LEVEL_KEYS: readonly StringKey[] = [
  'tools.dots.levelBeginner',
  'tools.dots.levelNovice',
  'tools.dots.levelIntermediate',
  'tools.dots.levelAdvanced',
  'tools.dots.levelElite',
  'tools.dots.levelWorldClass',
]

const LEVEL_CONTEXT_KEYS: readonly StringKey[] = [
  'tools.dots.contextBeginner',
  'tools.dots.contextNovice',
  'tools.dots.contextIntermediate',
  'tools.dots.contextAdvanced',
  'tools.dots.contextElite',
  'tools.dots.contextWorldClass',
]

function convertText(text: string, from: DotUnit, to: DotUnit): string {
  const value = parseWeightInput(text)
  if (value == null || value <= 0) return text
  const converted = from === 'kg'
    ? kgToLb(value)
    : Math.round(lbToKg(value) * 10) / 10
  return String(converted)
}

export function DotsToolView() {
  const colors = useThemeColors()
  const [unit, setUnit] = useState<DotUnit>('kg')
  const [sex, setSex] = useState<Sex>('male')
  const [squatText, setSquatText] = useState('')
  const [benchText, setBenchText] = useState('')
  const [deadliftText, setDeadliftText] = useState('')
  const [bodyweightText, setBodyweightText] = useState('')
  const [targetDotsText, setTargetDotsText] = useState('')

  const switchUnit = (next: DotUnit) => {
    if (next === unit) return
    setUnit(next)
    setSquatText(text => convertText(text, unit, next))
    setBenchText(text => convertText(text, unit, next))
    setDeadliftText(text => convertText(text, unit, next))
    setBodyweightText(text => convertText(text, unit, next))
  }

  const toKg = (text: string): number => {
    const value = parseWeightInput(text)
    if (value == null || !Number.isFinite(value) || value <= 0) return 0
    return unit === 'lb' ? lbToKg(value) : value
  }

  const squatKg = toKg(squatText)
  const benchKg = toKg(benchText)
  const deadliftKg = toKg(deadliftText)
  const bodyweightKg = toKg(bodyweightText)

  const hasLifts = squatKg > 0 || benchKg > 0 || deadliftKg > 0

  const result = useMemo(
    () => (hasLifts && bodyweightKg > 0 ? dotsFromLifts(squatKg, benchKg, deadliftKg, bodyweightKg, sex) : null),
    [benchKg, bodyweightKg, deadliftKg, hasLifts, sex, squatKg],
  )

  const levelIndex = result ? dotsLevelIndex(result.dots, sex) : null

  const targetDots = parseWeightInput(targetDotsText)
  const totalNeeded = useMemo(
    () => (targetDots != null && targetDots > 0 && bodyweightKg > 0 ? totalForTargetDots(targetDots, bodyweightKg, sex) : null),
    [bodyweightKg, sex, targetDots],
  )

  const scenarios = useMemo(
    () => (result ? dotsAcrossWeightClasses(result.total_kg, WEIGHT_CLASS_SCENARIOS_KG, sex) : []),
    [result, sex],
  )

  const formatWeight = (kg: number): string =>
    unit === 'lb' ? String(kgToLb(kg)) : String(Math.round(kg * 10) / 10)

  return (
    <ScrollView
      testID="tools-dots-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ToolCard testID="dots-inputs-card">
        <CardTitle>{t('tools.dots.title')}</CardTitle>
        <Segmented
          options={[
            { value: 'kg' as DotUnit, label: t('tools.unitKg') },
            { value: 'lb' as DotUnit, label: t('tools.unitLb') },
          ]}
          value={unit}
          onChange={switchUnit}
          testIDPrefix="dots-unit"
        />
        <Segmented
          options={[
            { value: 'male' as Sex, label: t('tools.dots.male') },
            { value: 'female' as Sex, label: t('tools.dots.female') },
          ]}
          value={sex}
          onChange={setSex}
          testIDPrefix="dots-sex"
        />
        <FieldLabel>{t('tools.dots.bodyweight', { unit })}</FieldLabel>
        <ToolInput value={bodyweightText} onChangeText={setBodyweightText} placeholder="0" testID="dots-bodyweight" />
        <FieldLabel>{t('tools.dots.squat', { unit })}</FieldLabel>
        <ToolInput value={squatText} onChangeText={setSquatText} placeholder="0" testID="dots-squat" />
        <FieldLabel>{t('tools.dots.bench', { unit })}</FieldLabel>
        <ToolInput value={benchText} onChangeText={setBenchText} placeholder="0" testID="dots-bench" />
        <FieldLabel>{t('tools.dots.deadlift', { unit })}</FieldLabel>
        <ToolInput value={deadliftText} onChangeText={setDeadliftText} placeholder="0" testID="dots-deadlift" />
      </ToolCard>

      {!hasLifts ? (
        <ToolCard testID="dots-empty-card">
          <HintText>{t('tools.dots.enterLifts')}</HintText>
        </ToolCard>
      ) : (
        <ToolCard testID="dots-result-card">
          <View style={styles.scoreBlock}>
            <Text style={[styles.scoreLabel, { color: colors.textMuted }]}>{t('tools.dots.score')}</Text>
            <Text
              testID="dots-score"
              style={[styles.scoreValue, { color: colors.accent }, tabularNums]}
            >
              {result ? result.dots.toFixed(2) : '0.00'}
            </Text>
          </View>
          {result ? (
            <>
              <StatRow>
                <StatCell
                  label={t('tools.dots.total')}
                  value={`${formatWeight(result.total_kg)} ${unit}`}
                  testID="dots-total"
                />
                <StatCell
                  label={t('tools.dots.bodyweightLabel')}
                  value={`${formatWeight(result.bodyweight_kg)} ${unit}`}
                  testID="dots-bodyweight-display"
                />
              </StatRow>
              {levelIndex != null ? (
                <View style={[styles.levelCard, { backgroundColor: colors.bgElevated }]}>
                  <Text style={[styles.levelName, { color: colors.accent }]}>
                    {t(LEVEL_KEYS[levelIndex])}
                  </Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                    {t(LEVEL_CONTEXT_KEYS[levelIndex])}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <HintText>{t('tools.dots.needBodyweight')}</HintText>
          )}
        </ToolCard>
      )}

      <ToolCard testID="dots-target-card">
        <CardTitle>{t('tools.dots.targetTitle')}</CardTitle>
        <HintText>{t('tools.dots.targetHint')}</HintText>
        <FieldLabel>{t('tools.dots.targetDots')}</FieldLabel>
        <ToolInput value={targetDotsText} onChangeText={setTargetDotsText} placeholder="300" testID="dots-target" />
        {totalNeeded != null ? (
          <Text testID="dots-required-total" style={[styles.requiredTotal, { color: colors.accent }, tabularNums]}>
            {t('tools.dots.requiredTotal', { value: formatWeight(totalNeeded), unit })}
          </Text>
        ) : bodyweightKg <= 0 && targetDots != null && targetDots > 0 ? (
          <HintText>{t('tools.dots.needBodyweight')}</HintText>
        ) : null}
      </ToolCard>

      {scenarios.length > 0 ? (
        <ToolCard testID="dots-scenarios-card">
          <SectionLabel>{t('tools.dots.scenariosTitle')}</SectionLabel>
          <HintText>{t('tools.dots.scenariosHint')}</HintText>
          {scenarios.map(scenario => {
            const delta = result ? scenario.dots - result.dots : 0
            const isCurrent = result != null && scenario.bodyweightKg === Math.round(result.bodyweight_kg * 10) / 10
            return (
              <View
                key={scenario.bodyweightKg}
                testID={`dots-scenario-${scenario.bodyweightKg}`}
                style={[
                  styles.scenarioRow,
                  isCurrent ? { backgroundColor: colors.accentBlueDim } : null,
                ]}
              >
                <Text style={[styles.scenarioBw, { color: colors.textPrimary }, tabularNums]}>
                  {`${scenario.bodyweightKg} kg`}
                </Text>
                <Text style={[styles.scenarioDots, { color: colors.textPrimary }, tabularNums]}>
                  {scenario.dots.toFixed(2)}
                </Text>
                <Text
                  style={[
                    styles.scenarioDelta,
                    { color: delta > 0 ? colors.accent : delta < 0 ? colors.destructive : colors.textMuted },
                    tabularNums,
                  ]}
                >
                  {result ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)}` : '—'}
                </Text>
              </View>
            )
          })}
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
  scoreBlock: {
    alignItems: 'center',
    gap: 2,
  },
  scoreLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  scoreValue: {
    fontSize: 40,
    fontWeight: '800',
  },
  levelCard: {
    borderRadius: 12,
    padding: 12,
    gap: 2,
  },
  levelName: {
    fontSize: 15,
    fontWeight: '700',
  },
  requiredTotal: {
    fontSize: 17,
    fontWeight: '700',
  },
  scenarioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  scenarioBw: {
    flex: 1,
    fontSize: 14,
  },
  scenarioDots: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'right',
  },
  scenarioDelta: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
})
