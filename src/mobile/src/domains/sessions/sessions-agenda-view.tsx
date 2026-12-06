import type { Program, Session } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { router } from 'expo-router'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { fetchProgram } from './api'
import { phaseColor } from './phases'
import {
  agendaWeekLabel,
  dayName,
  programWeekStartForAgenda,
  weekStartDayName,
} from './agenda-model'

interface WeekGroup {
  weekStart: string
  sessions: Session[]
}

function groupByWeek(sessions: Session[], program: Program): WeekGroup[] {
  const groups = new Map<string, Session[]>()
  const weekStartDay = weekStartDayName(
    program.meta.blocks?.find(block =>
      String(block.id ?? block.block_id ?? '') === (program.meta.current_block_id ?? 'current'),
    )?.week_start_day,
  )
  for (const session of sessions) {
    const weekStart = programWeekStartForAgenda(session.date, program.meta.program_start, weekStartDay)
    const existing = groups.get(weekStart)
    if (existing) existing.push(session)
    else groups.set(weekStart, [session])
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, group]) => ({ weekStart, sessions: group }))
}

function exerciseNames(session: Session): string[] {
  const entries = session.exercises.length > 0 ? session.exercises : session.planned_exercises ?? []
  return Array.from(new Set(entries.map(exercise => exercise.name)))
}

interface SessionRowProps {
  session: Session
  color: string
  onOpen: () => void
}

function SessionRow({ session, color, onOpen }: SessionRowProps) {
  const colors = useThemeColors()
  const names = exerciseNames(session)
  const preview = names.slice(0, 3).join(', ') || 'Rest Day'
  const exerciseCount = names.length
  return (
    <Pressable
      accessibilityRole="button"
      testID={`session-row-${session.id ?? session.date}`}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.bgSurface,
          borderColor: colors.borderSubtle,
          borderLeftColor: color,
          opacity: pressed ? 0.85 : session.completed ? 1 : 0.9,
        },
      ]}
    >
      <View style={styles.rowDate}>
        <Text style={[styles.rowDay, { color: colors.textPrimary }, tabularNums]}>
          {dayName(session.date).slice(0, 3)}
        </Text>
        <Text style={[styles.rowDateSub, { color: colors.textSecondary }, tabularNums]}>
          {session.date}
        </Text>
      </View>
      <View style={styles.rowMain}>
        <View style={[styles.phasePill, { backgroundColor: colors.bgElevated }]}>
          <Text style={[styles.phaseText, { color }]} numberOfLines={1}>
            {session.phase?.name || 'Session'}
          </Text>
        </View>
        <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={1}>
          {preview}
        </Text>
      </View>
      <View style={styles.rowMeta}>
        <Text style={[styles.metaText, { color: colors.textMuted }, tabularNums]}>
          {`${exerciseCount} ${t('sessions.exercises')}`}
        </Text>
        <Text style={[styles.metaText, { color: colors.textMuted }, tabularNums]}>
          {session.session_rpe !== null ? `RPE ${session.session_rpe}` : 'RPE --'}
        </Text>
      </View>
      {session.completed ? (
        <View style={[styles.doneBadge, { backgroundColor: colors.accentBlueDim }]}>
          <Text style={[styles.doneText, { color: colors.accent }]}>✓</Text>
        </View>
      ) : null}
    </Pressable>
  )
}

export interface SessionsAgendaViewProps {
  testID?: string
}

export function SessionsAgendaView({ testID = 'sessions-agenda' }: SessionsAgendaViewProps) {
  const colors = useThemeColors()
  const { refresh: refreshEntry } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const result = await fetchProgram()
      setProgram(result)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) return
      await load()
    })()
    return () => { active = false }
  }, [load])

  const currentBlock = program?.meta.current_block_id ?? 'current'
  const sessions = useMemo(() => {
    if (!program) return []
    return program.sessions
      .filter(session => (session.block ?? 'current') === currentBlock)
      .sort((a, b) => a.date.localeCompare(b.date))
  }, [program, currentBlock])

  const weeks = useMemo(
    () => (program ? groupByWeek(sessions, program) : []),
    [program, sessions],
  )

  const openSession = useCallback((session: Session) => {
    const index = sessions.indexOf(session)
    const path = session.id
      ? `/session/${encodeURIComponent(session.date)}?session=${encodeURIComponent(session.id)}`
      : `/session/${encodeURIComponent(session.date)}/${index}`
    router.push(path)
  }, [sessions])

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center', gap: 10 }]}>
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
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="sessions-retry"
            onPress={() => { void refreshEntry(); void load() }}
            style={({ pressed }) => [styles.retry, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      {weeks.length === 0 ? (
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaEmpty')}</Text>
        </View>
      ) : (
        <FlatList
          testID={testID}
          data={weeks}
          keyExtractor={item => item.weekStart}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={styles.weekGroup}>
              <Text style={[styles.weekHeading, { color: colors.textSecondary }, tabularNums]}>
                {`${t('sessions.week')} ${agendaWeekLabel(item.weekStart)}`}
              </Text>
              {item.sessions.map(session => (
                <SessionRow
                  key={session.id ?? `${session.date}-${session.week_number}`}
                  session={session}
                  color={session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8'}
                  onOpen={() => openSession(session)}
                />
              ))}
            </View>
          )}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  list: {
    padding: 16,
    gap: 20,
    paddingBottom: 32,
  },
  card: {
    margin: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  retry: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
  weekGroup: {
    gap: 10,
  },
  weekHeading: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 64,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowDate: {
    width: 64,
    gap: 2,
  },
  rowDay: {
    fontSize: 13,
    fontWeight: '600',
  },
  rowDateSub: {
    fontSize: 11,
  },
  rowMain: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  phasePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    maxWidth: '100%',
  },
  phaseText: {
    fontSize: 11,
    fontWeight: '700',
  },
  preview: {
    fontSize: 12,
  },
  rowMeta: {
    gap: 2,
    alignItems: 'flex-end',
  },
  metaText: {
    fontSize: 11,
  },
  doneBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  doneText: {
    fontSize: 12,
    fontWeight: '700',
  },
})
