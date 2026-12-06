import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { runExport, type RunExportOutcome } from './export-actions'
import type { ExportFormat, ExportKind, ExportWindow } from './api'

const KINDS: { kind: ExportKind; labelKey: 'exports.program' | 'exports.block' | 'exports.lifetime' }[] = [
  { kind: 'program', labelKey: 'exports.program' },
  { kind: 'block', labelKey: 'exports.block' },
  { kind: 'lifetime', labelKey: 'exports.lifetime' },
]

const FORMATS: { format: ExportFormat; labelKey: 'exports.format.xlsx' | 'exports.format.markdown' | 'exports.format.pdf' }[] = [
  { format: 'xlsx', labelKey: 'exports.format.xlsx' },
  { format: 'markdown', labelKey: 'exports.format.markdown' },
  { format: 'pdf', labelKey: 'exports.format.pdf' },
]

const RANGES: { value: string; labelKey: 'exports.range.current' | 'exports.range.previous1' | 'exports.range.previous4' | 'exports.range.block'; weeks: number | 'current' | 'block' }[] = [
  { value: 'current', labelKey: 'exports.range.current', weeks: 'current' },
  { value: 'previous1', labelKey: 'exports.range.previous1', weeks: 1 },
  { value: 'previous4', labelKey: 'exports.range.previous4', weeks: 4 },
  { value: 'block', labelKey: 'exports.range.block', weeks: 'block' },
]

function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

function shiftDays(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function windowFor(range: (typeof RANGES)[number]): ExportWindow {
  if (range.weeks === 'current') {
    return { key: 'current', start: shiftDays(-6), end: todayIso(), weekStart: 1, weekEnd: 1 }
  }
  if (range.weeks === 'block') {
    return { key: 'block', start: shiftDays(-83), end: todayIso(), weekStart: 1, weekEnd: 12 }
  }
  return { key: range.value, start: shiftDays(-7 * range.weeks), end: todayIso(), weekStart: 1, weekEnd: range.weeks }
}

export interface ExportsViewProps {
  testID?: string
}

export function ExportsView({ testID = 'exports-view' }: ExportsViewProps) {
  const colors = useThemeColors()
  const { access, roster } = useEntry()
  const [kind, setKind] = useState<ExportKind>('program')
  const [format, setFormat] = useState<ExportFormat>('xlsx')
  const [rangeValue, setRangeValue] = useState('current')
  const [athletePk, setAthletePk] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<RunExportOutcome | null>(null)
  const activeRef = useRef(false)

  useEffect(() => {
    activeRef.current = true
    return () => { activeRef.current = false }
  }, [])

  const athleteOptions = [
    ...(access?.athlete_pk ? [{ value: access.athlete_pk, label: access.athlete_display_name || access.athlete_pk }] : []),
    ...roster.map(item => ({ value: item.athlete_pk, label: item.display_name })),
  ]

  const start = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const range = RANGES.find(option => option.value === rangeValue) ?? RANGES[0]
      const outcome = await runExport({
        kind,
        format,
        athletePk: athletePk ?? undefined,
        window: kind === 'program' ? windowFor(range) : null,
      })
      if (!activeRef.current) return
      if (outcome.status === 'expired') {
        setError(t('exports.expired'))
        return
      }
      setDone(outcome)
    } catch (err) {
      if (activeRef.current) setError(err instanceof Error && err.message ? err.message : t('exports.failed'))
    } finally {
      if (activeRef.current) setBusy(false)
    }
  }, [busy, kind, format, rangeValue, athletePk])

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('exports.dataset')}</Text>
        <View style={styles.chipRow}>
          {KINDS.map(option => {
            const active = kind === option.kind
            return (
              <Pressable
                key={option.kind}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`exports-kind-${option.kind}`}
                disabled={busy}
                onPress={() => setKind(option.kind)}
                style={({ pressed }) => [
                  styles.chip,
                  { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                  {t(option.labelKey)}
                </Text>
              </Pressable>
            )
          })}
        </View>

        {kind === 'program' ? (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('exports.rangeLabel')}</Text>
            <View style={styles.chipRow}>
              {RANGES.map(option => {
                const active = rangeValue === option.value
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`exports-range-${option.value}`}
                    disabled={busy}
                    onPress={() => setRangeValue(option.value)}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                      {t(option.labelKey)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </>
        ) : null}

        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('exports.formatLabel')}</Text>
        <View style={styles.chipRow}>
          {FORMATS.map(option => {
            const active = format === option.format
            return (
              <Pressable
                key={option.format}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`exports-format-${option.format}`}
                disabled={busy}
                onPress={() => setFormat(option.format)}
                style={({ pressed }) => [
                  styles.chip,
                  { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                  {t(option.labelKey)}
                </Text>
              </Pressable>
            )
          })}
        </View>

        {athleteOptions.length > 1 ? (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('exports.athlete')}</Text>
            <View style={styles.chipRow}>
              {athleteOptions.map(option => {
                const active = athletePk === option.value
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`exports-athlete-${option.value}`}
                    disabled={busy}
                    onPress={() => setAthletePk(active ? null : option.value)}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
                      {option.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </>
        ) : null}

        {error ? (
          <View style={[styles.banner, { borderColor: colors.destructive }]} testID="exports-error">
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
          </View>
        ) : null}
        {done ? (
          <View style={[styles.banner, { borderColor: colors.statusCompleted }]} testID="exports-done">
            <Text style={{ color: colors.statusCompleted, fontSize: 13 }}>
              {done.status === 'shared'
                ? t('exports.shared', { filename: done.result?.filename ?? '' })
                : t('exports.saved', { filename: done.result?.filename ?? '' })}
            </Text>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          testID="exports-download"
          disabled={busy}
          onPress={() => { void start() }}
          style={({ pressed }) => [
            styles.downloadButton,
            { backgroundColor: colors.accent, opacity: busy ? 0.6 : pressed ? 0.85 : 1 },
          ]}
        >
          {busy ? (
            <ActivityIndicator color={colors.onAccent} />
          ) : (
            <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('exports.download')}</Text>
          )}
        </Pressable>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    maxWidth: '48%',
  },
  banner: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  downloadButton: {
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
})
