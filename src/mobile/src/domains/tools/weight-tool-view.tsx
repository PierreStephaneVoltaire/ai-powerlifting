import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { WeightEntry } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { kgToLb, lbToKg, parseWeightInput } from '@/domains/sessions/toolkit-calcs'
import { fetchProgram } from '@/domains/sessions/api'
import { addWeightEntry, fetchWeightLog, removeWeightEntry } from './tools-api'
import { CardTitle, FieldLabel, HintText, SectionLabel, Segmented, StatCell, StatRow, ToolCard, ToolInput } from './tools-ui'

type WeightUnit = 'kg' | 'lb'
type LoadState = 'loading' | 'ready' | 'error'

interface ProgramWeights {
  targetClassKg: number | null
  currentBwKg: number | null
}

function isoToday(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function daysBetween(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00`)
  const to = new Date(`${toIso}T00:00:00`)
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

export function WeightToolView() {
  const colors = useThemeColors()
  const { selectedAthlete } = useEntry()
  const [entries, setEntries] = useState<WeightEntry[]>([])
  const [program, setProgram] = useState<ProgramWeights>({ targetClassKg: null, currentBwKg: null })
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [reloadKey, setReloadKey] = useState(0)
  const [unit, setUnit] = useState<WeightUnit>('kg')
  const [newDate, setNewDate] = useState(isoToday)
  const [newWeightText, setNewWeightText] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    void (async () => {
      setLoadState('loading')
      try {
        const [log, programResult] = await Promise.all([
          fetchWeightLog(controller.signal),
          fetchProgram(controller.signal).catch(() => null),
        ])
        if (!active) return
        setEntries(log)
        setProgram({
          targetClassKg: programResult?.meta?.weight_class_kg ?? null,
          currentBwKg: programResult?.meta?.current_body_weight_kg ?? null,
        })
        setLoadState('ready')
      } catch {
        if (active) setLoadState('error')
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [reloadKey, selectedAthlete])

  const sortedEntries = useMemo(
    () => [...entries].sort((a, b) => b.date.localeCompare(a.date)),
    [entries],
  )

  const currentKg = sortedEntries[0]?.kg ?? program.currentBwKg ?? 0
  const targetClassKg = program.targetClassKg ?? 74

  const weightDelta = useMemo(() => {
    if (!currentKg) return null
    const deltaKg = currentKg - targetClassKg
    return { deltaKg, over: deltaKg > 0 }
  }, [currentKg, targetClassKg])

  const rateOfChange = useMemo(() => {
    if (sortedEntries.length < 2) return null
    const newest = sortedEntries[0]
    const oldest = sortedEntries[sortedEntries.length - 1]
    const daysDiff = Math.abs(daysBetween(oldest.date, newest.date))
    if (daysDiff === 0) return null
    const kgDiff = newest.kg - oldest.kg
    return { kgPerWeek: (kgDiff / daysDiff) * 7, losing: kgDiff < 0 }
  }, [sortedEntries])

  const peakWeekKg = currentKg > 0 ? Math.round(currentKg * 0.975 * 10) / 10 : null

  const progressPct = useMemo(() => {
    if (!currentKg || !targetClassKg) return 0
    if (currentKg > targetClassKg) {
      return Math.min(100, ((currentKg - targetClassKg) / targetClassKg) * 100)
    }
    return Math.min(100, (currentKg / targetClassKg) * 100)
  }, [currentKg, targetClassKg])

  const toKg = (text: string): number | null => {
    const value = parseWeightInput(text)
    if (value == null || !Number.isFinite(value) || value <= 0) return null
    return unit === 'lb' ? lbToKg(value) : value
  }

  const displayWeight = (kg: number): string =>
    unit === 'lb' ? String(kgToLb(kg)) : String(Math.round(kg * 10) / 10)

  const handleAddEntry = async () => {
    if (saving) return
    const kg = toKg(newWeightText)
    if (kg == null) {
      setSaveError(t('tools.weight.invalidWeight'))
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
      setSaveError(t('tools.weight.invalidDate'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await addWeightEntry({ date: newDate, kg })
      setEntries(previous => {
        const withoutDate = previous.filter(entry => entry.date !== newDate)
        return [...withoutDate, { date: newDate, kg }].sort((a, b) => b.date.localeCompare(a.date))
      })
      setNewWeightText('')
    } catch {
      setSaveError(t('tools.weight.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const handleRemoveEntry = async (date: string) => {
    try {
      await removeWeightEntry(date)
      setEntries(previous => previous.filter(entry => entry.date !== date))
    } catch {
      setSaveError(t('tools.weight.removeFailed'))
    }
  }

  if (loadState === 'loading') {
    return (
      <View style={[styles.loadingScreen, { backgroundColor: colors.bgBase }]}>
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (loadState === 'error') {
    return (
      <View style={[styles.loadingScreen, { backgroundColor: colors.bgBase }]}>
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.error')}</Text>
        <Pressable
          accessibilityRole="button"
          testID="tools-weight-retry"
          onPress={() => setReloadKey(previous => previous + 1)}
          style={({ pressed }) => [
            styles.retry,
            { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    )
  }

  return (
    <ScrollView
      testID="tools-weight-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ToolCard testID="weight-progress-card">
        <Segmented
          options={[
            { value: 'kg' as WeightUnit, label: t('tools.unitKg') },
            { value: 'lb' as WeightUnit, label: t('tools.unitLb') },
          ]}
          value={unit}
          onChange={setUnit}
          testIDPrefix="weight-unit"
        />
        <StatRow>
          <StatCell
            label={t('tools.weight.current')}
            value={`${displayWeight(currentKg)} ${unit}`}
            testID="weight-current"
          />
          <StatCell
            label={t('tools.weight.targetClass')}
            value={unit === 'lb' ? `${kgToLb(targetClassKg)} lb` : `${targetClassKg} kg`}
            testID="weight-target-class"
          />
        </StatRow>

        <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${progressPct}%`,
                backgroundColor: currentKg <= targetClassKg ? colors.accent : colors.destructive,
              },
            ]}
          />
        </View>

        {weightDelta ? (
          <View
            testID="weight-delta"
            style={[
              styles.deltaCard,
              { backgroundColor: weightDelta.over ? colors.statusFailedDim : colors.accentBlueDim },
            ]}
          >
            <Text style={{ color: weightDelta.over ? colors.statusFailed : colors.accent, fontSize: 14, fontWeight: '600' }}>
              {t(weightDelta.over ? 'tools.weight.over' : 'tools.weight.under', {
                value: displayWeight(Math.abs(weightDelta.deltaKg)),
                unit,
              })}
            </Text>
          </View>
        ) : null}

        <StatRow>
          <StatCell
            label={t('tools.weight.rate')}
            value={
              rateOfChange
                ? `${rateOfChange.losing ? '-' : '+'}${Math.abs(rateOfChange.kgPerWeek).toFixed(2)} kg/wk`
                : '—'
            }
            valueColor={rateOfChange?.losing ? colors.accent : rateOfChange ? colors.destructive : undefined}
            testID="weight-rate"
          />
          <StatCell
            label={t('tools.weight.peakWeek')}
            value={peakWeekKg != null ? `${displayWeight(peakWeekKg)} ${unit}` : '—'}
            testID="weight-peak-week"
          />
        </StatRow>
      </ToolCard>

      <ToolCard testID="weight-add-card">
        <CardTitle>{t('tools.weight.logWeight')}</CardTitle>
        <FieldLabel>{t('tools.weight.date')}</FieldLabel>
        <ToolInput value={newDate} onChangeText={setNewDate} placeholder="YYYY-MM-DD" keyboardType="default" testID="weight-date" />
        <FieldLabel>{t('tools.weight.weightLabel', { unit })}</FieldLabel>
        <ToolInput value={newWeightText} onChangeText={setNewWeightText} placeholder={unit} testID="weight-input" />
        <Pressable
          accessibilityRole="button"
          testID="weight-add"
          disabled={saving || newWeightText.trim() === ''}
          onPress={() => { void handleAddEntry() }}
          style={({ pressed }) => [
            styles.addButton,
            {
              backgroundColor: colors.accent,
              opacity: saving || newWeightText.trim() === '' ? 0.5 : pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>
            {saving ? t('common.saving') : t('tools.weight.addEntry')}
          </Text>
        </Pressable>
        {saveError ? (
          <Text testID="weight-error" style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>
            {saveError}
          </Text>
        ) : null}
      </ToolCard>

      {sortedEntries.length > 0 ? (
        <ToolCard testID="weight-history-card">
          <View style={styles.historyHeader}>
            <SectionLabel>{t('tools.weight.history')}</SectionLabel>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {t('tools.weight.entryCount', { count: sortedEntries.length })}
            </Text>
          </View>
          {sortedEntries.map(entry => (
            <View key={entry.date} style={styles.historyRow} testID={`weight-entry-${entry.date}`}>
              <View style={styles.historyMeta}>
                <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>
                  {entry.date}
                </Text>
              </View>
              <Text style={[{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }, tabularNums]}>
                {`${displayWeight(entry.kg)} ${unit}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('tools.weight.removeEntry')}
                testID={`weight-remove-${entry.date}`}
                onPress={() => { void handleRemoveEntry(entry.date) }}
                style={({ pressed }) => [styles.removeButton, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={{ color: colors.destructive, fontSize: 14, fontWeight: '700' }}>×</Text>
              </Pressable>
            </View>
          ))}
        </ToolCard>
      ) : (
        <ToolCard testID="weight-empty-card">
          <HintText>{t('tools.weight.empty')}</HintText>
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
  loadingScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  retry: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 24,
  },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  deltaCard: {
    borderRadius: 12,
    padding: 10,
  },
  addButton: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 8,
  },
  historyMeta: {
    flex: 1,
  },
  removeButton: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
