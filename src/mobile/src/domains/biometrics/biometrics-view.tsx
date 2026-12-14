import type { DietNote, Program, WeightEntry } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native'
import { Host, Picker } from '@expo/ui'
import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { MenuView } from '@expo/ui/community/menu'
import { AppIcon } from '@/ui/app-icon'
import { SwipeToDeleteRow } from '@/ui/swipe-to-delete-row'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { t } from '@/i18n/strings'
import { fatigueMid, liftDeadlift, liftSquat, tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { NativeChart } from '@/ui/native-chart'
import { addWeightEntry, fetchBiometricsProgram, fetchWeightLog, removeWeightEntry } from './api'
import { currentBlockId, recordBlock } from './block-scope'
import { updateDietNotes } from './diet-api'

const PAGE_SIZE = 2

function parseIsoDateInput(value: string): Date {
  return new Date(`${value}T00:00:00`)
}

function formatIsoDateInput(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

type NutritionMetric = 'avg_daily_calories' | 'avg_protein_g' | 'avg_carb_g' | 'avg_fat_g' | 'avg_sleep_hours'

const NUTRITION_SERIES: readonly NutritionMetric[] = [
  'avg_daily_calories',
  'avg_protein_g',
  'avg_carb_g',
  'avg_fat_g',
  'avg_sleep_hours',
]

interface ChartPoint {
  x: string
  y: number
  color: string
}

function todayString(): string {
  return new Date().toISOString().split('T')[0]
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00`)
  return !Number.isNaN(parsed.getTime())
}

function parseOptionalNumber(text: string): number | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const value = Number(trimmed.replace(',', '.'))
  return Number.isFinite(value) ? value : undefined
}

function numberText(value: number | undefined): string {
  return value == null ? '' : String(value)
}

function formatWeight(kg: number): string {
  return `${Math.round(kg * 10) / 10} kg`
}

interface DraftState {
  date: string
  avg_daily_calories: string
  avg_protein_g: string
  avg_carb_g: string
  avg_fat_g: string
  avg_sleep_hours: string
  water_intake: string
  water_unit: 'litres' | 'cups'
  consistent: boolean | null
  notes: string
}

function draftFrom(note: DietNote): DraftState {
  return {
    date: note.date,
    avg_daily_calories: numberText(note.avg_daily_calories),
    avg_protein_g: numberText(note.avg_protein_g),
    avg_carb_g: numberText(note.avg_carb_g),
    avg_fat_g: numberText(note.avg_fat_g),
    avg_sleep_hours: numberText(note.avg_sleep_hours),
    water_intake: numberText(note.water_intake),
    water_unit: note.water_unit ?? 'litres',
    consistent: note.consistent ?? null,
    notes: note.notes,
  }
}

function noteFromDraft(date: string, draft: DraftState): DietNote {
  return {
    date: draft.date || date,
    notes: draft.notes,
    avg_daily_calories: parseOptionalNumber(draft.avg_daily_calories),
    avg_protein_g: parseOptionalNumber(draft.avg_protein_g),
    avg_carb_g: parseOptionalNumber(draft.avg_carb_g),
    avg_fat_g: parseOptionalNumber(draft.avg_fat_g),
    avg_sleep_hours: parseOptionalNumber(draft.avg_sleep_hours),
    water_intake: parseOptionalNumber(draft.water_intake),
    water_unit: draft.water_unit,
    consistent: draft.consistent ?? undefined,
  }
}

export interface BiometricsViewProps {
  testID?: string
}

export function BiometricsView({ testID = 'biometrics-view' }: BiometricsViewProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { readOnly: entryReadOnly, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [notes, setNotes] = useState<DietNote[]>([])
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({})
  const [weightLog, setWeightLog] = useState<WeightEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saved, setSaved] = useState(false)
  const [page, setPage] = useState(0)
  const [weightDate, setWeightDate] = useState(() => todayString())
  const [weightKg, setWeightKg] = useState('')
  const [weightSaving, setWeightSaving] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const [loadedProgram, loadedWeights] = await Promise.all([
          fetchBiometricsProgram(),
          fetchWeightLog().catch(() => [] as WeightEntry[]),
        ])
        if (!active) return
        const scoped = [...(loadedProgram.diet_notes ?? [])]
          .filter((note) => recordBlock(note, 'diet_notes', loadedProgram) === currentBlockId(loadedProgram))
          .sort((a, b) => b.date.localeCompare(a.date))
        const nextDrafts: Record<string, DraftState> = {}
        for (const note of scoped) nextDrafts[note.date] = draftFrom(note)
        setProgram(loadedProgram)
        setNotes(scoped)
        setDrafts(nextDrafts)
        setWeightLog(loadedWeights)
        setPage(0)
        setSaved(false)
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete])

  const hasChanges = useMemo(() => {
    return notes.some((note) => {
      const draft = drafts[note.date]
      if (!draft) return true
      return JSON.stringify(noteFromDraft(note.date, draft)) !== JSON.stringify(note)
    })
  }, [notes, drafts])

  const pageCount = Math.max(1, Math.ceil(notes.length / PAGE_SIZE))
  const visibleNotes = useMemo(
    () => notes.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [notes, page],
  )

  const updateDraft = useCallback((date: string, updates: Partial<DraftState>) => {
    setDrafts((previous) => {
      const current = previous[date] ?? draftFrom({ date, notes: '' })
      return { ...previous, [date]: { ...current, ...updates } }
    })
    setSaved(false)
  }, [])

  const addEntry = useCallback(() => {
    const today = todayString()
    if (notes.some((note) => note.date === today)) {
      setSaveError(true)
      return
    }
    setNotes((previous) => [{ date: today, notes: '' }, ...previous])
    setDrafts((previous) => ({ ...previous, [today]: draftFrom({ date: today, notes: '' }) }))
    setPage(0)
    setSaved(false)
  }, [notes])

  const removeEntry = useCallback((date: string) => {
    if (entryReadOnly) return
    Alert.alert(t('biometrics.deleteEntryTitle'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: () => {
          setNotes((previous) => previous.filter((note) => note.date !== date))
          setDrafts((previous) => {
            const next = { ...previous }
            delete next[date]
            return next
          })
          setSaved(false)
        },
      },
    ])
  }, [entryReadOnly])

  const handleSave = useCallback(async () => {
    if (saving) return
    setSaving(true)
    setSaveError(false)
    try {
      const sorted = notes
        .map((note) => noteFromDraft(note.date, drafts[note.date] ?? draftFrom(note)))
        .sort((a, b) => b.date.localeCompare(a.date))
      await updateDietNotes(sorted)
      setNotes(sorted)
      setDrafts(Object.fromEntries(sorted.map((note) => [note.date, draftFrom(note)])))
      setSaved(true)
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }, [notes, drafts, saving])

  const addWeight = useCallback(async () => {
    const kg = parseOptionalNumber(weightKg)
    if (!isValidIsoDate(weightDate) || kg == null || kg <= 0) {
      setSaveError(true)
      return
    }
    setWeightSaving(true)
    try {
      await addWeightEntry({ date: weightDate, kg })
      setWeightLog((previous) => [
        ...previous.filter((entry) => entry.date !== weightDate),
        { date: weightDate, kg },
      ].sort((a, b) => b.date.localeCompare(a.date)))
      setWeightKg('')
    } catch {
      setSaveError(true)
    } finally {
      setWeightSaving(false)
    }
  }, [weightDate, weightKg])

  const deleteWeight = useCallback(async (date: string) => {
    if (entryReadOnly) return
    try {
      await removeWeightEntry(date)
      setWeightLog((previous) => previous.filter((entry) => entry.date !== date))
    } catch {
      setSaveError(true)
    }
  }, [entryReadOnly])

  const weightTrendData = useMemo(
    () => [...weightLog]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => ({ x: entry.date, y: entry.kg })),
    [weightLog],
  )

  const nutritionMetricColors = useMemo<Record<NutritionMetric, string>>(() => ({
    avg_daily_calories: colors.accent,
    avg_protein_g: colors.statusCompleted,
    avg_carb_g: liftSquat,
    avg_fat_g: fatigueMid,
    avg_sleep_hours: liftDeadlift,
  }), [colors])

  const nutritionChartData = useMemo(() => {
    const data: ChartPoint[] = []
    for (const metric of NUTRITION_SERIES) {
      const points = notes
        .filter((note) => typeof note[metric] === 'number' && Number.isFinite(note[metric] as number))
        .map((note) => ({ x: note.date, y: note[metric] as number }))
        .sort((a, b) => a.x.localeCompare(b.x))
      if (points.length < 2) continue
      for (const point of points) {
        data.push({ x: point.x, y: point.y, color: nutritionMetricColors[metric] })
      }
    }
    return data
  }, [notes, nutritionMetricColors])

  if (loading) {
    return (
      <View style={[styles.screen, styles.center, { backgroundColor: colors.bgBase }]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (error || !program) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('biometrics.loadError')}</Text>
        </View>
      </View>
    )
  }

  const readOnly = entryReadOnly || saving

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <View style={styles.toolbar}>
        <View style={styles.toolbarCopy}>
          <Text style={[styles.toolbarSubtitle, { color: colors.textSecondary }]}>{t('biometrics.subtitle')}</Text>
        </View>
        {!readOnly ? (
          <Pressable
            accessibilityRole="button"
            testID="biometrics-add-entry"
            onPress={addEntry}
            style={({ pressed }) => [styles.secondaryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('biometrics.addEntry')}</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <View testID="biometrics-weight" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{t('biometrics.weightTitle')}</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('biometrics.weightSubtitle')}</Text>
          {!readOnly ? (
            <View style={styles.weightRow}>
              <View style={[styles.input, styles.weightDateInput, styles.dateField, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                <DateTimePicker
                  value={isValidIsoDate(weightDate) ? parseIsoDateInput(weightDate) : new Date()}
                  mode="date"
                  display="compact"
                  presentation="inline"
                  accentColor={colors.accent}
                  onValueChange={(_event, date) => setWeightDate(formatIsoDateInput(date))}
                  testID="biometrics-weight-date"
                />
              </View>
              <TextInput
                accessibilityLabel={t('biometrics.weightKg')}
                testID="biometrics-weight-kg"
                value={weightKg}
                onChangeText={setWeightKg}
                placeholder="kg"
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                style={[styles.input, styles.weightKgInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
              />
              <Pressable
                accessibilityRole="button"
                testID="biometrics-weight-add"
                disabled={weightSaving || !weightKg.trim()}
                onPress={() => { void addWeight() }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  styles.weightAddButton,
                  { backgroundColor: colors.accent, opacity: weightSaving || !weightKg.trim() ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('common.save')}</Text>
              </Pressable>
            </View>
          ) : null}
          {weightTrendData.length >= 2 ? (
            <NativeChart
              type="area"
              data={weightTrendData}
              height={160}
              color={colors.accent}
              title={t('biometrics.trendTitle')}
              testID="biometrics-weight-chart"
            />
          ) : weightTrendData.length === 1 ? (
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('biometrics.noTrendData')}</Text>
          ) : null}
          {weightLog.length === 0 ? (
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('biometrics.weightEmpty')}</Text>
          ) : (
            <View style={styles.weightList}>
              {[...weightLog].sort((a, b) => b.date.localeCompare(a.date)).map((entry) => (
                <SwipeToDeleteRow
                  key={entry.date}
                  testID={`biometrics-weight-row-${entry.date}`}
                  disabled={readOnly}
                  onRequestDelete={() => { void deleteWeight(entry.date) }}
                >
                  <View style={[styles.weightRowItem, { borderColor: colors.borderSubtle }]}>
                    <Text style={{ color: colors.textPrimary, fontSize: 14, ...tabularNums }}>{entry.date}</Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 14, fontWeight: '600', ...tabularNums }}>
                      {formatWeight(entry.kg)}
                    </Text>
                    {!readOnly ? (
                      <MenuView
                        title={entry.date}
                        actions={[{ id: 'delete', title: t('common.delete'), attributes: { destructive: true } }]}
                        onPressAction={() => { void deleteWeight(entry.date) }}
                        testID={`biometrics-weight-menu-${entry.date}`}
                      >
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('sessions.moreActions')}
                          style={({ pressed }) => [styles.rowMenuButton, { opacity: pressed ? 0.7 : 1 }]}
                        >
                          <AppIcon ios="ellipsis.circle" android="more_horiz" size={18} color={colors.accent} />
                        </Pressable>
                      </MenuView>
                    ) : null}
                  </View>
                </SwipeToDeleteRow>
              ))}
            </View>
          )}
        </View>

        {nutritionChartData.length > 0 ? (
          <View
            testID="biometrics-nutrition-trend"
            style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
          >
            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{t('biometrics.nutritionTrendTitle')}</Text>
            <NativeChart
              type="line"
              data={nutritionChartData}
              height={160}
              showLegend
              testID="biometrics-nutrition-chart"
            />
          </View>
        ) : null}

        {saveError ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.destructive }]}>
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{t('biometrics.saveFailed')}</Text>
          </View>
        ) : null}
        {saved && !saving ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('biometrics.saved')}</Text>
          </View>
        ) : null}

        {notes.length === 0 ? (
          <View style={[styles.card, styles.emptyCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
              {t('biometrics.empty')}
            </Text>
          </View>
        ) : (
          <>
            {notes.length > PAGE_SIZE ? (
              <View style={styles.pager}>
                <Text style={{ color: colors.textSecondary, fontSize: 13, ...tabularNums }}>
                  {`${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, notes.length)} / ${notes.length}`}
                </Text>
                <View style={styles.pagerButtons}>
                  <Pressable
                    accessibilityRole="button"
                    testID="biometrics-page-prev"
                    disabled={page === 0}
                    onPress={() => { setPage((current) => current - 1) }}
                    style={({ pressed }) => [
                      styles.pagerButton,
                      { backgroundColor: colors.bgElevated, opacity: page === 0 ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }}>{t('biometrics.previous')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    testID="biometrics-page-next"
                    disabled={page + 1 >= pageCount}
                    onPress={() => { setPage((current) => current + 1) }}
                    style={({ pressed }) => [
                      styles.pagerButton,
                      { backgroundColor: colors.bgElevated, opacity: page + 1 >= pageCount ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }}>{t('biometrics.next')}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            <View style={styles.list}>
              {visibleNotes.map((note) => {
                const draft = drafts[note.date] ?? draftFrom(note)
                return (
                  <View key={note.date} testID={`biometrics-entry-${note.date}`} style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
                    <View style={styles.entryHeader}>
                      <TextInput
                        accessibilityLabel={t('biometrics.dateLabel')}
                        testID={`biometrics-entry-date-${note.date}`} 
                        value={draft.date}
                        onChangeText={(value) => { updateDraft(note.date, { date: value }) }}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor={colors.textMuted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!readOnly}
                        style={[styles.input, styles.entryDateInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                      />
                      {!readOnly ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('common.delete')}
                          testID={`biometrics-entry-delete-${note.date}`}  
                          onPress={() => { removeEntry(note.date) }}
                          style={({ pressed }) => [styles.smallButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                        >
                          <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>{t('common.delete')}</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    <View style={styles.metricGrid}>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.calories')}</Text>
                        <TextInput
                          accessibilityLabel={t('biometrics.calories')}
                          testID={`biometrics-entry-calories-${note.date}`}  
                          value={draft.avg_daily_calories}
                          onChangeText={(value) => { updateDraft(note.date, { avg_daily_calories: value }) }}
                          placeholder="2500"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                          editable={!readOnly}
                          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                        />
                      </View>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.protein')}</Text>
                        <TextInput
                          accessibilityLabel={t('biometrics.protein')}
                          testID={`biometrics-entry-protein-${note.date}`}   
                          value={draft.avg_protein_g}
                          onChangeText={(value) => { updateDraft(note.date, { avg_protein_g: value }) }}
                          placeholder="180"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                          editable={!readOnly}
                          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                        />
                      </View>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.carbs')}</Text>
                        <TextInput
                          accessibilityLabel={t('biometrics.carbs')}
                          testID={`biometrics-entry-carbs-${note.date}`}    
                          value={draft.avg_carb_g}
                          onChangeText={(value) => { updateDraft(note.date, { avg_carb_g: value }) }}
                          placeholder="250"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                          editable={!readOnly}
                          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                        />
                      </View>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.fat')}</Text>
                        <TextInput
                          accessibilityLabel={t('biometrics.fat')}
                          testID={`biometrics-entry-fat-${note.date}`}     
                          value={draft.avg_fat_g}
                          onChangeText={(value) => { updateDraft(note.date, { avg_fat_g: value }) }}
                          placeholder="80"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                          editable={!readOnly}
                          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                        />
                      </View>
                    </View>

                    <View style={styles.metricGrid}>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.sleep')}</Text>
                        <TextInput
                          accessibilityLabel={t('biometrics.sleep')}
                          testID={`biometrics-entry-sleep-${note.date}`}    
                          value={draft.avg_sleep_hours}
                          onChangeText={(value) => { updateDraft(note.date, { avg_sleep_hours: value }) }}
                          placeholder="7.5"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                          editable={!readOnly}
                          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                        />
                      </View>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.water')}</Text>
                        <View style={styles.waterRow}>
                          <TextInput
                            accessibilityLabel={t('biometrics.water')}
                            testID={`biometrics-entry-water-${note.date}`}  
                            value={draft.water_intake}
                            onChangeText={(value) => { updateDraft(note.date, { water_intake: value }) }}
                            placeholder="2.5"
                            placeholderTextColor={colors.textMuted}
                            keyboardType="decimal-pad"
                            editable={!readOnly}
                            style={[styles.input, styles.waterInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
                          />
                          <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                            <Picker<'litres' | 'cups'>
                              selectedValue={draft.water_unit}
                              onValueChange={(value) => { updateDraft(note.date, { water_unit: value }) }}
                              enabled={!readOnly}
                              accessibilityLabel={t('biometrics.waterUnit')}
                              testID={`biometrics-entry-water-unit-${note.date}`} 
                            >
                              <Picker.Item label='L' value='litres' />
                              <Picker.Item label={t('biometrics.cups')} value='cups' />
                            </Picker>
                          </Host>
                        </View>
                      </View>
                      <View style={styles.metricCell}>
                        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.consistency')}</Text>
                        <SegmentedControl
                          testID={`biometrics-entry-consistency-${note.date}`}
                          enabled={!readOnly}
                          values={[t('biometrics.consistent'), t('biometrics.onOff')]}
                          selectedIndex={draft.consistent === false ? 1 : 0}
                          tintColor={colors.accent}
                          appearance={colorScheme === 'dark' ? 'dark' : 'light'}
                          onChange={() => { updateDraft(note.date, { consistent: draft.consistent !== true }) }}
                        />
                      </View>
                    </View>

                    <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('biometrics.notes')}</Text>
                    <TextInput
                      accessibilityLabel={t('biometrics.notes')}
                      testID={`biometrics-entry-notes-${note.date}`}          
                      value={draft.notes}
                      onChangeText={(value) => { updateDraft(note.date, { notes: value }) }}
                      placeholder={t('biometrics.notesPlaceholder')}
                      placeholderTextColor={colors.textMuted}
                      multiline
                      editable={!readOnly}
                      style={[styles.input, styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                    />
                  </View>
                )
              })}
            </View>
          </>
        )}

        {!readOnly ? (
          <Pressable
            accessibilityRole="button"
            testID="biometrics-save"
            disabled={saving || !hasChanges}
            onPress={() => { void handleSave() }}
            style={({ pressed }) => [
              styles.primaryButton,
              { backgroundColor: colors.accent, opacity: saving || !hasChanges ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>
              {saving ? t('biometrics.saving') : t('common.save')}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  toolbarCopy: {
    flex: 1,
    gap: 2,
  },
  toolbarTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  toolbarSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  content: {
    padding: 16,
    paddingTop: 4,
    gap: 12,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  dateField: {
    justifyContent: 'center',
  },
  rowMenuButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weightRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  weightDateInput: {
    flex: 1,
    minWidth: 130,
  },
  weightKgInput: {
    width: 90,
  },
  weightAddButton: {
    paddingHorizontal: 18,
  },
  weightList: {
    gap: 6,
  },
  weightRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  secondaryButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallButton: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pagerButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  pagerButton: {
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  list: {
    gap: 12,
  },
  entryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  entryDateInput: {
    flex: 1,
    maxWidth: 180,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  inputMultiline: {
    minHeight: 80,
    paddingTop: 10,
    paddingBottom: 10,
    textAlignVertical: 'top',
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCell: {
    flex: 1,
    minWidth: 130,
    gap: 6,
  },
  waterRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  waterInput: {
    flex: 1,
  },
})
