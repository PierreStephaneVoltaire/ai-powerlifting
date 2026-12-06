import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import type { CompetitionAttempt, LiftResults } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { toDisplayUnit } from '@/domains/competitions'
import {
  EmptyNote,
  ErrorNote,
  fetchAthleteContext,
  FormCard,
  LoadingRow,
  MetricRow,
  PrimaryButton,
  StatusPill,
  useDevicePrefs,
  type AthleteContext,
  type AthleteContextCompetitionEntry,
} from '@/domains/settings'

function formatWeight(kg: number | null | undefined, unit: 'kg' | 'lb'): string {
  if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0) return '--'
  const display = toDisplayUnit(kg, unit)
  return Number.isInteger(display) ? `${display}` : display.toFixed(1)
}

function phaseLabel(phase: AthleteContext['phase']): string {
  if (!phase) return t('athleteDetails.phaseUnscheduled')
  if (typeof phase === 'string') return phase
  return phase.name ?? t('athleteDetails.phaseUnscheduled')
}

function liftLabel(lift: string): string {
  if (lift === 'squat') return t('publicProfile.squat')
  if (lift === 'bench') return t('publicProfile.bench')
  if (lift === 'deadlift') return t('publicProfile.deadlift')
  return lift
}

export interface AthleteDetailsViewProps {
  testID?: string
}

export function AthleteDetailsView({ testID = 'athlete-details-view' }: AthleteDetailsViewProps) {
  const colors = useThemeColors()
  const { viewingOther, selectedAthlete, access, selectAthlete } = useEntry()
  const prefs = useDevicePrefs()
  const [context, setContext] = useState<AthleteContext | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [returning, setReturning] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const next = await fetchAthleteContext()
      setContext(next)
    } catch {
      setError(t('athleteDetails.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      if (!active) return
      await load()
    })()
    return () => { active = false }
  }, [load])

  const returnToOwn = useCallback(async () => {
    setReturning(true)
    try {
      await selectAthlete(null)
    } catch {
      void load()
    } finally {
      setReturning(false)
    }
  }, [selectAthlete, load])

  const canReadCompetition = (access?.permissions ?? []).includes('competition:read')

  if (loading && !context) {
    return (
      <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <LoadingRow />
      </View>
    )
  }

  if (!context) {
    return (
      <View testID={testID} style={[styles.screen, styles.content, { backgroundColor: colors.bgBase }]}>
        <ErrorNote message={error ?? t('athleteDetails.loadFailed')} />
        <PrimaryButton label={t('common.retry')} onPress={() => { void load() }} testID="athlete-details-retry" />
      </View>
    )
  }

  const estimated = context.estimated_maxes ?? {}

  return (
    <ScrollView testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      {viewingOther ? (
        <FormCard testID="athlete-details-context">
          <StatusPill label={t('athleteDetails.delegatedView')} tone="accent" />
          <Text style={[styles.title, { color: colors.textPrimary }]}>{context.profile.display_name}</Text>
          {context.profile.federations?.length ? (
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {context.profile.federations.join(' · ')}
            </Text>
          ) : null}
          <PrimaryButton
            label={t('entryBanner.returnToOwn')}
            onPress={() => { void returnToOwn() }}
            busy={returning}
            testID="athlete-details-return-own"
          />
        </FormCard>
      ) : (
        <FormCard testID="athlete-details-context">
          <Text style={[styles.title, { color: colors.textPrimary }]}>{context.profile.display_name}</Text>
          {context.profile.federations?.length ? (
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {context.profile.federations.join(' · ')}
            </Text>
          ) : null}
          {selectedAthlete === context.profile.athlete_pk ? (
            <PrimaryButton
              label={t('entryBanner.returnToOwn')}
              onPress={() => { void returnToOwn() }}
              busy={returning}
              testID="athlete-details-return-own"
            />
          ) : null}
        </FormCard>
      )}

      <FormCard title={t('athleteDetails.currentBlock')} testID="athlete-details-block">
        {context.block ? (
          <>
            <Text style={[styles.blockName, { color: colors.textPrimary }]}>{context.block.name}</Text>
            <MetricRow label={t('athleteDetails.phase')} value={phaseLabel(context.phase)} testID="athlete-details-phase" />
          </>
        ) : (
          <EmptyNote message={t('athleteDetails.noBlock')} />
        )}
      </FormCard>

      <FormCard title={t('athleteDetails.estimates')} testID="athlete-details-estimates">
        {typeof estimated.method === 'string' ? (
          <Text style={[styles.meta, { color: colors.textMuted }]}>
            {t('athleteDetails.estimatesSource')}: {estimated.method.replace(/_/g, ' ')}
          </Text>
        ) : null}
        {(['squat', 'bench', 'deadlift'] as const).map(lift => {
          const value = estimated[lift]
          return (
            <MetricRow
              key={lift}
              label={liftLabel(lift)}
              value={typeof value === 'number' ? `${formatWeight(value, prefs.unit)} ${prefs.unit}` : t('athleteDetails.notAvailable')}
              testID={`athlete-details-estimate-${lift}`}
            />
          )
        })}
      </FormCard>

      <FormCard title={t('athleteDetails.tiedMeets')} testID="athlete-details-meets">
        {context.competitions.length === 0 ? (
          <EmptyNote message={t('athleteDetails.noMeets')} />
        ) : (
          context.competitions.map(entry => (
            <MeetCard key={entry.sk} entry={entry} unit={prefs.unit} />
          ))
        )}
        {canReadCompetition ? (
          <Pressable
            accessibilityRole="button"
            testID="athlete-details-competition-entries"
            onPress={() => { router.push('/designer/competitions') }}
            style={({ pressed }) => [styles.linkButton, { borderColor: colors.accent, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.linkText, { color: colors.accent }]}>{t('athleteDetails.competitionEntries')}</Text>
          </Pressable>
        ) : null}
      </FormCard>

      <FormCard title={t('athleteDetails.blockNotes')} testID="athlete-details-notes">
        {context.notes.length === 0 ? (
          <EmptyNote message={t('athleteDetails.noNotes')} />
        ) : (
          context.notes.map((note, index) => (
            <View key={`${note.date ?? ''}:${index}`} style={styles.noteCard}>
              {note.date ? <Text style={[styles.noteDate, { color: colors.textMuted }]}>{note.date}</Text> : null}
              <Text style={[styles.noteText, { color: colors.textPrimary }]}>{note.notes}</Text>
            </View>
          ))
        )}
      </FormCard>
    </ScrollView>
  )
}

interface MeetCardProps {
  entry: AthleteContextCompetitionEntry
  unit: 'kg' | 'lb'
}

function MeetCard({ entry, unit }: MeetCardProps) {
  const colors = useThemeColors()
  const attempts: CompetitionAttempt[] = entry.post_meet_report?.attempts ?? []
  const results: LiftResults | undefined = entry.results
  const entryUnit = entry.units ?? unit
  return (
    <View style={[styles.meetCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]} testID={`athlete-details-meet-${entry.sk}`}>
      <Text style={[styles.meetName, { color: colors.textPrimary }]}>
        {entry.name || entry.competition_name || t('athleteDetails.competitionFallback')}
      </Text>
      {entry.date || entry.start_date ? (
        <Text style={[styles.meetDate, { color: colors.textSecondary }]}>{entry.date || entry.start_date}</Text>
      ) : null}
      {entry.notes ? <Text style={[styles.meetNotes, { color: colors.textSecondary }]}>{entry.notes}</Text> : null}
      {attempts.length > 0 ? (
        <View style={styles.attemptList}>
          {attempts.map(attempt => (
            <MetricRow
              key={attempt.attempt_id || `${attempt.lift}:${attempt.attempt_number}`}
              label={`${liftLabel(attempt.lift)} ${attempt.attempt_number}`}
              value={attempt.kg == null ? t('athleteDetails.notSet') : `${formatWeight(attempt.kg, entryUnit)} ${entryUnit} · ${attempt.result}`}
              testID={`athlete-details-attempt-${entry.sk}-${attempt.lift}-${attempt.attempt_number}`}
            />
          ))}
        </View>
      ) : (
        <Text style={[styles.meetEmpty, { color: colors.textMuted }]}>{t('athleteDetails.noAttempts')}</Text>
      )}
      {results ? (
        <Text style={[styles.meetTotal, { color: colors.textPrimary }, tabularNums]}>
          {t('publicProfile.total')}: {formatWeight(results.total_kg, entryUnit)} {entryUnit}
        </Text>
      ) : null}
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
    paddingBottom: 40,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
  },
  blockName: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  meetCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 6,
  },
  meetName: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  meetDate: {
    fontSize: 13,
  },
  meetNotes: {
    fontSize: 13,
    lineHeight: 18,
  },
  meetEmpty: {
    fontSize: 13,
    lineHeight: 18,
  },
  meetTotal: {
    fontSize: 14,
    fontWeight: '700',
  },
  attemptList: {
    gap: 4,
  },
  noteCard: {
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  noteDate: {
    fontSize: 12,
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
  },
  linkButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  linkText: {
    fontSize: 14,
    fontWeight: '700',
  },
})
