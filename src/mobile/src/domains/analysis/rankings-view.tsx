import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { computeBlockMaxes, activeBlockId } from '@/domains/dashboard/model'
import { DASH, formatNumber } from './format'
import { analyzeStats, fetchProgram, fetchRankingPercentile, fetchStatCategories } from './api'
import { Badge, Card, CardTitle, Chip, LinkButton, Muted, Row } from './ui'
import { calculateDots, RANKING_COUNTRIES } from './ranking-locations'
import type {
  CategoriesResponse,
  RankingPercentileCard,
  RankingPercentileResult,
  StatResult,
  StatsAnalyzeResponse,
} from './types'

interface FilterSelection {
  sex: string | null
  equipment: string | null
  country: string | null
  region: string | null
  federation: string | null
  ageClass: string | null
  eventType: string | null
  year: string | null
}

const EMPTY_FILTERS: FilterSelection = {
  sex: null,
  equipment: null,
  country: null,
  region: null,
  federation: null,
  ageClass: null,
  eventType: null,
  year: null,
}

interface LiftInputs {
  squat: string
  bench: string
  deadlift: string
  bodyweight: string
}

const EMPTY_INPUTS: LiftInputs = { squat: '', bench: '', deadlift: '', bodyweight: '' }

const STAT_LABELS: Record<string, StringKey> = {
  Squat: 'rankings.squat',
  Bench: 'rankings.bench',
  Deadlift: 'rankings.deadlift',
  Total: 'rankings.total',
  Dots: 'rankings.dots',
}


const PERCENTILE_SCOPES: { key: 'global' | 'national' | 'regional'; labelKey: StringKey }[] = [
  { key: 'global', labelKey: 'rankings.global' },
  { key: 'national', labelKey: 'rankings.national' },
  { key: 'regional', labelKey: 'rankings.regional' },
]

const CARD_KEYS: { liftKey: keyof RankingPercentileCard; meanKey: keyof RankingPercentileCard; labelKey: StringKey }[] = [
  { liftKey: 'squat', meanKey: 'top10_mean_squat', labelKey: 'rankings.squat' },
  { liftKey: 'bench', meanKey: 'top10_mean_bench', labelKey: 'rankings.bench' },
  { liftKey: 'deadlift', meanKey: 'top10_mean_deadlift', labelKey: 'rankings.deadlift' },
  { liftKey: 'total', meanKey: 'top10_mean_total', labelKey: 'rankings.total' },
]

function parseInput(value: string): number | undefined {
  if (value.trim() === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function OptionChips({
  options,
  value,
  onSelect,
  testIDPrefix,
}: {
  options: string[]
  value: string | null
  onSelect: (next: string | null) => void
  testIDPrefix: string
}) {
  const limited = options.slice(0, 60)
  if (limited.length === 0) {
    return <Muted>{t('rankings.noOptions')}</Muted>
  }
  return (
    <Row>
      <Chip
        label={t('rankings.all')}
        active={value === null}
        testID={`${testIDPrefix}-all`}
        onPress={() => onSelect(null)}
      />
      {limited.map((option) => (
        <Chip
          key={option}
          label={option}
          active={value === option}
          testID={`${testIDPrefix}-${option}`}
          onPress={() => onSelect(value === option ? null : option)}
        />
      ))}
    </Row>
  )
}

function StatBlock({ lift, stat }: { lift: string; stat: StatResult }) {
  const colors = useThemeColors()
  const label = STAT_LABELS[lift]
  return (
    <View testID={`rankings-stat-${lift}`} style={styles.statBlock}>
      <Text style={[styles.valueText, { color: colors.textPrimary }]}>
        {label ? t(label) : lift}
      </Text>
      <View style={styles.statGrid}>
        <View style={styles.statCell}>
          <Muted>{t('rankings.percentile')}</Muted>
          <Text style={[styles.statValue, { color: colors.textPrimary }, tabularNums]}>
            {formatNumber(stat.percentile, 1)}
          </Text>
        </View>
        <View style={styles.statCell}>
          <Muted>{t('rankings.rank')}</Muted>
          <Text style={[styles.statValue, { color: colors.textPrimary }, tabularNums]}>
            #{formatNumber(stat.rank, 0)}
          </Text>
        </View>
        <View style={styles.statCell}>
          <Muted>{t('rankings.beatTied')}</Muted>
          <Text style={[styles.statValue, { color: colors.textPrimary }, tabularNums]}>
            {stat.beat} / {stat.tied}
          </Text>
        </View>
        <View style={styles.statCell}>
          <Muted>{t('rankings.pctOfMax')}</Muted>
          <Text style={[styles.statValue, { color: colors.textPrimary }, tabularNums]}>
            {formatNumber(stat.pct_of_max, 1)}%
          </Text>
        </View>
      </View>
      <Muted style={tabularNums}>
        {t('rankings.statDetail', {
          n: formatNumber(stat.n, 0),
          mean: formatNumber(stat.mean, 1),
          median: formatNumber(stat.median, 1),
          max: formatNumber(stat.max, 1),
        })}
      </Muted>
    </View>
  )
}

function PercentileScopeCard({
  scope,
  card,
  sampleSize,
  hasLifts,
}: {
  scope: string
  card: RankingPercentileCard | null
  sampleSize: number | null
  hasLifts: boolean
}) {
  const colors = useThemeColors()
  return (
    <View testID={`rankings-percentile-${scope}`} style={styles.statBlock}>
      <View style={styles.rowBetween}>
        <Text style={[styles.valueText, { color: colors.textPrimary }]}>{scope}</Text>
        {sampleSize != null ? (
          <Badge label={`n=${formatNumber(sampleSize, 0)}`} />
        ) : null}
      </View>
      {card ? (
        CARD_KEYS.map(({ liftKey, meanKey, labelKey }) => {
          const beaten = card[liftKey]
          const mean = card[meanKey]
          if (beaten == null && mean == null) return null
          return (
            <View key={String(liftKey)} style={styles.percentileRow}>
              <Text style={[styles.bodyText, { color: colors.textSecondary }]}>{t(labelKey)}</Text>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {beaten != null ? formatNumber(beaten, 1) : DASH}
              </Text>
              <Muted style={tabularNums}>
                {mean != null ? t('rankings.top10Mean', { value: formatNumber(mean, 1) }) : DASH}
              </Muted>
            </View>
          )
        })
      ) : (
        <Muted>{hasLifts ? t('rankings.noLiftsForScope') : t('rankings.enterLiftsFirst')}</Muted>
      )}
    </View>
  )
}

export function RankingsView() {
  const colors = useThemeColors()
  const [sexCode, setSexCode] = useState<'M' | 'F'>('M')
  const [categoriesState, setCategoriesState] = useState<CategoriesResponse | null>(null)
  const [categoriesError, setCategoriesError] = useState<string | null>(null)
  const [filters, setFilters] = useState<FilterSelection>(EMPTY_FILTERS)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [inputs, setInputs] = useState<LiftInputs>(EMPTY_INPUTS)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysis, setAnalysis] = useState<StatsAnalyzeResponse | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [percentile, setPercentile] = useState<RankingPercentileResult | null>(null)
  const [percentileLoading, setPercentileLoading] = useState(false)
  const [percentileError, setPercentileError] = useState<string | null>(null)
  const [percentileLoaded, setPercentileLoaded] = useState(false)

  const categories = categoriesState?.categories ?? null

  const regionOptions = useMemo(() => {
    if (filters.country && categories?.country_regions?.[filters.country]) {
      return categories.country_regions[filters.country]
    }
    return categories?.regions ?? []
  }, [categories, filters.country])

  const federationOptions = useMemo(() => {
    if (filters.region && categories?.region_federations?.[filters.region]) {
      return categories.region_federations[filters.region]
    }
    if (filters.country && categories?.country_federations?.[filters.country]) {
      return categories.country_federations[filters.country]
    }
    return categories?.federations ?? []
  }, [categories, filters.country, filters.region])

  const squat = parseInput(inputs.squat)
  const bench = parseInput(inputs.bench)
  const deadlift = parseInput(inputs.deadlift)
  const bodyweight = parseInput(inputs.bodyweight)
  const derivedTotal = squat != null && bench != null && deadlift != null ? squat + bench + deadlift : null
  const derivedDots = derivedTotal != null && bodyweight != null
    ? calculateDots(derivedTotal, bodyweight, sexCode === 'M' ? 'male' : 'female')
    : null

  const hasLifts = squat != null || bench != null || deadlift != null

  const handleAnalyze = async () => {
    setAnalyzing(true)
    setAnalysisError(null)
    try {
      const result = await analyzeStats({
        squat,
        bench,
        deadlift,
        bodyweight,
        sex_code: sexCode,
        federation: filters.federation ?? undefined,
        country: filters.country ?? undefined,
        region: filters.region ?? undefined,
        equipment: filters.equipment ?? undefined,
        sex: filters.sex ?? undefined,
        age_class: filters.ageClass ?? undefined,
        year: filters.year ? Number(filters.year) : undefined,
        event_type: filters.eventType ?? undefined,
      })
      setAnalysis(result)
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : String(error))
    } finally {
      setAnalyzing(false)
    }
  }

  const handlePercentile = async () => {
    setPercentileLoading(true)
    setPercentileError(null)
    try {
      const result = await fetchRankingPercentile({
        squat_kg: squat,
        bench_kg: bench,
        deadlift_kg: deadlift,
        bodyweight_kg: bodyweight,
        sex_code: sexCode,
        country: filters.country ?? undefined,
        region: filters.region ?? undefined,
        age_class: filters.ageClass ?? undefined,
        equipment: filters.equipment ?? undefined,
      })
      setPercentile(result)
      setPercentileLoaded(true)
    } catch (error) {
      setPercentileError(error instanceof Error ? error.message : String(error))
    } finally {
      setPercentileLoading(false)
    }
  }

  const loadCategories = useCallback(async () => {
    setCategoriesError(null)
    try {
      const result = await fetchStatCategories()
      setCategoriesState(result)
      if (result.error) setCategoriesError(result.error)
    } catch (error) {
      setCategoriesError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) return
      await loadCategories()
    })()
    return () => { active = false }
  }, [loadCategories])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const program = await fetchProgram()
        if (!active) return
        if (program.meta?.sex === 'female') setSexCode('F')
        const blockId = activeBlockId(program.meta?.blocks, program.meta?.current_block_id)
        const maxes = computeBlockMaxes(program.sessions ?? [], blockId)
        const round1 = (value: number) => String(Math.round(value * 10) / 10)
        setInputs((prev) => ({
          squat: prev.squat || (maxes.squat > 0 ? round1(maxes.squat) : ''),
          bench: prev.bench || (maxes.bench > 0 ? round1(maxes.bench) : ''),
          deadlift: prev.deadlift || (maxes.deadlift > 0 ? round1(maxes.deadlift) : ''),
          bodyweight: prev.bodyweight || (program.meta?.current_body_weight_kg > 0 ? round1(program.meta.current_body_weight_kg) : ''),
        }))
      } catch {
        if (active) setSexCode('M')
      }
    })()
    return () => { active = false }
  }, [])

  return (
    <ScrollView
      testID="rankings-view"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{t('rankings.subtitle')}</Text>

      {categoriesState?.loading ? (
        <Card testID="rankings-dataset-loading">
          <Row>
            <ActivityIndicator color={colors.accent} size="small" />
            <Muted>{t('rankings.datasetLoading')}</Muted>
          </Row>
          <LinkButton
            label={t('common.retry')}
            testID="rankings-dataset-retry"
            onPress={() => { void loadCategories() }}
          />
        </Card>
      ) : null}

      {categoriesError && !categoriesState?.loading ? (
        <Card testID="rankings-dataset-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{categoriesError}</Text>
          <LinkButton
            label={t('common.retry')}
            testID="rankings-dataset-error-retry"
            onPress={() => { void loadCategories() }}
          />
        </Card>
      ) : null}

      <Card testID="rankings-filters-summary">
        <View style={styles.rowBetween}>
          <CardTitle>{t('rankings.filters')}</CardTitle>
          <Row>
            <LinkButton
              label={t('rankings.openFilters')}
              testID="rankings-open-filters"
              onPress={() => setSheetOpen(true)}
            />
            <LinkButton
              label={t('rankings.clear')}
              testID="rankings-clear-filters"
              disabled={Object.values(filters).every((value) => value === null)}
              onPress={() => setFilters(EMPTY_FILTERS)}
            />
          </Row>
        </View>
        <Row>
          {(['sex', 'equipment', 'country', 'region', 'federation', 'ageClass', 'eventType', 'year'] as const)
            .filter((key) => filters[key] !== null)
            .map((key) => (
              <Badge
                key={key}
                label={`${t(`rankings.filter.${key}` as StringKey)}: ${filters[key]}`}
                tone="accent"
              />
            ))}
          {Object.values(filters).every((value) => value === null) ? (
            <Muted>{t('rankings.noFilters')}</Muted>
          ) : null}
        </Row>
      </Card>

      <Card testID="rankings-inputs-card">
        <CardTitle>{t('rankings.yourNumbers')}</CardTitle>
        <View style={styles.inputRow}>
          <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('rankings.squat')}</Text>
          <TextInput
            testID="rankings-input-squat"
            value={inputs.squat}
            onChangeText={(value) => setInputs((previous) => ({ ...previous, squat: value }))}
            keyboardType="decimal-pad"
            placeholder="kg"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
        </View>
        <View style={styles.inputRow}>
          <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('rankings.bench')}</Text>
          <TextInput
            testID="rankings-input-bench"
            value={inputs.bench}
            onChangeText={(value) => setInputs((previous) => ({ ...previous, bench: value }))}
            keyboardType="decimal-pad"
            placeholder="kg"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
        </View>
        <View style={styles.inputRow}>
          <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('rankings.deadlift')}</Text>
          <TextInput
            testID="rankings-input-deadlift"
            value={inputs.deadlift}
            onChangeText={(value) => setInputs((previous) => ({ ...previous, deadlift: value }))}
            keyboardType="decimal-pad"
            placeholder="kg"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
        </View>
        <View style={styles.inputRow}>
          <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('rankings.bodyweight')}</Text>
          <TextInput
            testID="rankings-input-bodyweight"
            value={inputs.bodyweight}
            onChangeText={(value) => setInputs((previous) => ({ ...previous, bodyweight: value }))}
            keyboardType="decimal-pad"
            placeholder="kg"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
        </View>
        {(derivedTotal != null || derivedDots != null) ? (
          <Muted style={tabularNums}>
            {derivedTotal != null ? `${t('rankings.total')}: ${formatNumber(derivedTotal, 1)} kg` : ''}
            {derivedTotal != null && derivedDots != null ? ' · ' : ''}
            {derivedDots != null ? `DOTS: ${formatNumber(derivedDots, 2)}` : ''}
          </Muted>
        ) : null}
        <Row>
          <LinkButton
            label={t('rankings.compare')}
            testID="rankings-compare"
            disabled={!hasLifts || analyzing || Boolean(categoriesState?.loading)}
            onPress={() => { void handleAnalyze() }}
          />
          <LinkButton
            label={t('rankings.percentiles')}
            testID="rankings-percentiles"
            disabled={!hasLifts || percentileLoading || Boolean(categoriesState?.loading)}
            onPress={() => { void handlePercentile() }}
          />
        </Row>
      </Card>

      {analysisError ? (
        <Card testID="rankings-analysis-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{analysisError}</Text>
        </Card>
      ) : null}

      {analysis ? (
        <Card testID="rankings-analysis-card">
          <CardTitle>
            {t('rankings.resultsTitle', { count: formatNumber(analysis.dataset_size, 0) })}
          </CardTitle>
          {analysis.computed.total_kg != null ? (
            <Muted style={tabularNums}>
              {t('rankings.computedSummary', {
                total: formatNumber(analysis.computed.total_kg, 1),
                dots: analysis.computed.dots != null ? formatNumber(analysis.computed.dots, 2) : DASH,
              })}
            </Muted>
          ) : null}
          {Object.keys(analysis.analysis).length === 0 ? (
            <Muted>{t('rankings.noLifts')}</Muted>
          ) : (
            Object.entries(analysis.analysis).map(([lift, stat]) => (
              <StatBlock key={lift} lift={lift} stat={stat} />
            ))
          )}
        </Card>
      ) : null}

      {percentileLoading ? (
        <Card testID="rankings-percentile-loading">
          <Row>
            <ActivityIndicator color={colors.accent} size="small" />
            <Muted>{t('common.loading')}</Muted>
          </Row>
        </Card>
      ) : null}

      {percentileError ? (
        <Card testID="rankings-percentile-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{percentileError}</Text>
        </Card>
      ) : null}

      {percentile && !percentileLoading ? (
        <Card testID="rankings-percentile-card">
          <CardTitle>{t('rankings.percentilePeerComparison')}</CardTitle>
          {percentile.weight_class_label ? (
            <Muted>{percentile.weight_class_label}</Muted>
          ) : null}
          <View style={styles.scopeGrid}>
            {PERCENTILE_SCOPES.map(({ key, labelKey }) => {
              const card = key === 'global' ? percentile.global : key === 'national' ? percentile.national : percentile.regional
              const sampleSize = key === 'global'
                ? percentile.meta.global_n
                : key === 'national'
                  ? percentile.meta.national_n
                  : percentile.meta.regional_n
              return (
                <PercentileScopeCard
                  key={key}
                  scope={t(labelKey)}
                  card={card}
                  sampleSize={sampleSize}
                  hasLifts={hasLifts}
                />
              )
            })}
          </View>
          {percentileLoaded && !percentile.global.squat && !percentile.global.bench && !percentile.global.deadlift && !percentile.global.total ? (
            <Muted>{t('rankings.noMatchingLifters')}</Muted>
          ) : null}
        </Card>
      ) : null}

        <BottomSheet index={sheetOpen ? 0 : -1} snapPoints={['85%']} onClose={() => setSheetOpen(false)} backgroundStyle={{ backgroundColor: colors.bgSurface }}>
          <View style={[styles.sheet, { backgroundColor: colors.bgSurface }]} testID="rankings-filter-sheet">
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('rankings.filters')}</Text>
              <LinkButton
                label={t('common.close')}
                testID="rankings-close-filters"
                onPress={() => setSheetOpen(false)}
              />
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.sex')}</Text>
              <OptionChips
                options={categories?.sex ?? []}
                value={filters.sex}
                onSelect={(next) => setFilters((previous) => ({ ...previous, sex: next }))}
                testIDPrefix="rankings-filter-sex"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.equipment')}</Text>
              <OptionChips
                options={categories?.equipment ?? []}
                value={filters.equipment}
                onSelect={(next) => setFilters((previous) => ({ ...previous, equipment: next }))}
                testIDPrefix="rankings-filter-equipment"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.country')}</Text>
              <OptionChips
                options={[...RANKING_COUNTRIES]}
                value={filters.country}
                onSelect={(next) => setFilters((previous) => ({ ...previous, country: next, region: null, federation: null }))}
                testIDPrefix="rankings-filter-country"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.region')}</Text>
              <OptionChips
                options={regionOptions}
                value={filters.region}
                onSelect={(next) => setFilters((previous) => ({ ...previous, region: next, federation: null }))}
                testIDPrefix="rankings-filter-region"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.federation')}</Text>
              <OptionChips
                options={federationOptions}
                value={filters.federation}
                onSelect={(next) => setFilters((previous) => ({ ...previous, federation: next }))}
                testIDPrefix="rankings-filter-federation"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.ageClass')}</Text>
              <OptionChips
                options={categories?.age_classes ?? []}
                value={filters.ageClass}
                onSelect={(next) => setFilters((previous) => ({ ...previous, ageClass: next }))}
                testIDPrefix="rankings-filter-age"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.eventType')}</Text>
              <OptionChips
                options={categories?.event_types ?? []}
                value={filters.eventType}
                onSelect={(next) => setFilters((previous) => ({ ...previous, eventType: next }))}
                testIDPrefix="rankings-filter-event"
              />
              <Text style={[styles.filterLabel, { color: colors.textPrimary }]}>{t('rankings.filter.year')}</Text>
              <OptionChips
                options={(categories?.years ?? []).map(String)}
                value={filters.year}
                onSelect={(next) => setFilters((previous) => ({ ...previous, year: next }))}
                testIDPrefix="rankings-filter-year"
              />
            </ScrollView>
          </View>
        </BottomSheet>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputLabel: {
    width: 110,
    fontSize: 13,
  },
  input: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
  },
  statBlock: {
    gap: 6,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCell: {
    flex: 1,
    minWidth: 70,
    gap: 2,
  },
  statValue: {
    fontSize: 17,
    fontWeight: '700',
  },
  valueText: {
    fontSize: 15,
    fontWeight: '700',
  },
  bodyText: {
    fontSize: 13,
  },
  percentileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  scopeGrid: {
    gap: 4,
  },
  filterLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 4,
  },
  sheet: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetBody: {
    paddingBottom: 24,
  },
})
