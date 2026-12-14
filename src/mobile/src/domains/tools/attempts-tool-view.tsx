import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { Host, Switch } from '@expo/ui'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { parseWeightInput } from '@/domains/sessions/toolkit-calcs'
import { fetchProgram } from '@/domains/sessions/api'
import { attemptTriple } from './tools-calc'
import { updateProgramMetaFields } from './tools-api'
import { CardTitle, FieldLabel, HintText, SectionLabel, ToolCard, ToolInput } from './tools-ui'

type LiftKey = 'squat' | 'bench' | 'deadlift'

interface LiftForm {
  maxText: string
  incremental: boolean
  incrementText: string
}

interface AttemptPctForm {
  opener: string
  second: string
  third: string
}

const LIFTS: readonly LiftKey[] = ['squat', 'bench', 'deadlift']

const LIFT_NAME_KEYS: Record<LiftKey, StringKey> = {
  squat: 'tools.squat.name',
  bench: 'tools.bench.name',
  deadlift: 'tools.deadlift.name',
}

const DEFAULT_PCT: AttemptPctForm = { opener: '90', second: '95.5', third: '100' }

function ratioToPercentText(ratio: number): string {
  const percent = ratio <= 1.5 ? ratio * 100 : ratio
  const rounded = Math.round(percent * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function percentTextToRatio(text: string): number | null {
  const value = parseWeightInput(text)
  if (value == null) return null
  const percent = value > 1.5 ? value : value * 100
  if (percent <= 0 || percent > 120) return null
  return Math.round((percent / 100) * 1000) / 1000
}

function emptyLift(): LiftForm {
  return { maxText: '', incremental: false, incrementText: '5' }
}

export function AttemptsToolView() {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [liftForms, setLiftForms] = useState<Record<LiftKey, LiftForm>>({
    squat: emptyLift(),
    bench: emptyLift(),
    deadlift: emptyLift(),
  })
  const [pctForm, setPctForm] = useState<AttemptPctForm>(DEFAULT_PCT)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    void (async () => {
      try {
        const program = await fetchProgram(controller.signal)
        if (!active) return
      const manualMaxes = program.meta.manual_maxes ?? { squat: 0, bench: 0, deadlift: 0 }
      const targetMaxes = {
        squat: program.meta.target_squat_kg ?? 0,
        bench: program.meta.target_bench_kg ?? 0,
        deadlift: program.meta.target_dl_kg ?? 0,
      }
      const settings = program.meta.lift_attempt_settings ?? {}
      const nextForms = {} as Record<LiftKey, LiftForm>
      for (const lift of LIFTS) {
        const stored = settings[lift]
        const max = stored?.max || manualMaxes[lift] || targetMaxes[lift] || 0
        nextForms[lift] = {
          maxText: max > 0 ? String(max) : '',
          incremental: Boolean(stored?.incremental),
          incrementText: stored?.increment != null ? String(stored.increment) : '5',
        }
      }
      setLiftForms(nextForms)
      const storedPct = program.meta.attempt_pct
      setPctForm({
        opener: ratioToPercentText(storedPct?.opener ?? 0.9),
        second: ratioToPercentText(storedPct?.second ?? 0.955),
        third: ratioToPercentText(storedPct?.third ?? 1),
      })
        setLoaded(true)
      } catch {
        if (active) setLoaded(true)
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [])

  const pcts = useMemo(() => {
    return {
      opener: percentTextToRatio(pctForm.opener) ?? 0.9,
      second: percentTextToRatio(pctForm.second) ?? 0.955,
      third: percentTextToRatio(pctForm.third) ?? 1,
    }
  }, [pctForm])

  const results = useMemo(() => {
    const output = {} as Record<LiftKey, { opener: number; second: number; third: number }>
    for (const lift of LIFTS) {
      const form = liftForms[lift]
      const max = parseWeightInput(form.maxText) ?? 0
      const increment = parseWeightInput(form.incrementText) ?? 5
      output[lift] = attemptTriple(max, form.incremental, increment, pcts)
    }
    return output
  }, [liftForms, pcts])

  const projectedTotal = useMemo(
    () => LIFTS.reduce((sum, lift) => sum + results[lift].third, 0),
    [results],
  )

  const hasAnyMax = LIFTS.some(lift => (parseWeightInput(liftForms[lift].maxText) ?? 0) > 0)

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    setSaveError(null)
    setSaved(false)
    try {
      const liftSettings: Record<string, { max: number; incremental: boolean; increment: number }> = {}
      const manualMaxes: Record<string, number> = {}
      for (const lift of LIFTS) {
        const form = liftForms[lift]
        const max = parseWeightInput(form.maxText) ?? 0
        const increment = parseWeightInput(form.incrementText) ?? 5
        liftSettings[lift] = { max, incremental: form.incremental, increment }
        manualMaxes[lift] = max
      }
      await updateProgramMetaFields({
        lift_attempt_settings: liftSettings,
        manual_maxes: manualMaxes,
        attempt_pct: {
          opener: percentTextToRatio(pctForm.opener) ?? 0.9,
          second: percentTextToRatio(pctForm.second) ?? 0.955,
          third: percentTextToRatio(pctForm.third) ?? 1,
        },
      })
      setSaved(true)
    } catch {
      setSaveError(t('tools.attempts.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const formatKg = (kg: number): string => String(Math.round(kg * 2) / 2)

  return (
    <ScrollView
      testID="tools-attempts-view"
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ToolCard testID="attempts-pct-card">
        <CardTitle>{t('tools.attempts.multipliers')}</CardTitle>
        <HintText>{t('tools.attempts.multipliersHint')}</HintText>
        <FieldLabel>{t('tools.attempts.openerPct')}</FieldLabel>
        <ToolInput
          value={pctForm.opener}
          onChangeText={value => setPctForm(previous => ({ ...previous, opener: value }))}
          placeholder="90"
          testID="attempts-opener-pct"
        />
        <FieldLabel>{t('tools.attempts.secondPct')}</FieldLabel>
        <ToolInput
          value={pctForm.second}
          onChangeText={value => setPctForm(previous => ({ ...previous, second: value }))}
          placeholder="95.5"
          testID="attempts-second-pct"
        />
        <FieldLabel>{t('tools.attempts.thirdPct')}</FieldLabel>
        <ToolInput
          value={pctForm.third}
          onChangeText={value => setPctForm(previous => ({ ...previous, third: value }))}
          placeholder="100"
          testID="attempts-third-pct"
        />
      </ToolCard>

      {LIFTS.map(lift => {
        const form = liftForms[lift]
        const liftResults = results[lift]
        return (
          <ToolCard key={lift} testID={`attempts-${lift}-card`}>
            <View style={styles.liftHeader}>
              <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }}>
                {t(LIFT_NAME_KEYS[lift])}
              </Text>
              <View style={styles.incrementalRow}>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                  {t('tools.attempts.incremental')}
                </Text>
                <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                  <Switch
                    label=""
                    value={form.incremental}
                    onValueChange={incremental => {
                      setLiftForms(previous => ({
                        ...previous,
                        [lift]: { ...previous[lift], incremental },
                      }))
                    }}
                    testID={`attempts-${lift}-incremental`}
                  />
                </Host>
              </View>
            </View>
            <FieldLabel>{t('tools.attempts.targetMax')}</FieldLabel>
            <ToolInput
              value={form.maxText}
              onChangeText={value => {
                setLiftForms(previous => ({
                  ...previous,
                  [lift]: { ...previous[lift], maxText: value },
                }))
              }}
              placeholder="0"
              testID={`attempts-${lift}-max`}
            />
            {form.incremental ? (
              <>
                <FieldLabel>{t('tools.attempts.increment')}</FieldLabel>
                <ToolInput
                  value={form.incrementText}
                  onChangeText={value => {
                    setLiftForms(previous => ({
                      ...previous,
                      [lift]: { ...previous[lift], incrementText: value },
                    }))
                  }}
                  placeholder="5"
                  testID={`attempts-${lift}-increment`}
                />
              </>
            ) : null}
            <View style={styles.resultBlock}>
              <View style={styles.resultRow}>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('tools.attempts.opener')}</Text>
                <Text style={[{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }, tabularNums]}>
                  {`${formatKg(liftResults.opener)} kg`}
                </Text>
              </View>
              <View style={styles.resultRow}>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('tools.attempts.second')}</Text>
                <Text style={[{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }, tabularNums]}>
                  {`${formatKg(liftResults.second)} kg`}
                </Text>
              </View>
              <View style={styles.resultRow}>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('tools.attempts.third')}</Text>
                <Text style={[{ color: colors.accent, fontSize: 15, fontWeight: '700' }, tabularNums]}>
                  {`${formatKg(liftResults.third)} kg`}
                </Text>
              </View>
            </View>
          </ToolCard>
        )
      })}

      <ToolCard testID="attempts-total-card">
        <SectionLabel>{t('tools.attempts.projectedTotal')}</SectionLabel>
        <Text
          testID="attempts-projected-total"
          style={[styles.totalValue, { color: hasAnyMax ? colors.accent : colors.textMuted }, tabularNums]}
        >
          {hasAnyMax ? `${projectedTotal.toFixed(1)} kg` : '—'}
        </Text>
      </ToolCard>

      <Pressable
        accessibilityRole="button"
        testID="attempts-save"
        disabled={saving || !loaded}
        onPress={() => { void handleSave() }}
        style={({ pressed }) => [
          styles.saveButton,
          { backgroundColor: colors.accent, opacity: saving || !loaded ? 0.5 : pressed ? 0.85 : 1 },
        ]}
      >
        <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
          {saving ? t('common.saving') : t('common.save')}
        </Text>
      </Pressable>
      {saved ? (
        <Text testID="attempts-saved" style={{ color: colors.statusCompleted, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>
          {t('common.saved')}
        </Text>
      ) : null}
      {saveError ? (
        <Text testID="attempts-save-error" style={{ color: colors.destructive, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>
          {saveError}
        </Text>
      ) : null}
      {!loaded ? (
        <HintText>{t('common.loading')}</HintText>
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
  liftHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  incrementalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resultBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.35)',
    paddingTop: 8,
    gap: 2,
  },
  resultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 28,
  },
  totalValue: {
    fontSize: 30,
    fontWeight: '800',
    textAlign: 'center',
  },
  saveButton: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
