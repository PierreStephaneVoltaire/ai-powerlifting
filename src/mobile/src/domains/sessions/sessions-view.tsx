import type { Program, Session } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { router } from 'expo-router'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native'
import { Host, Picker } from '@expo/ui'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { createSession, fetchProgram } from './api'
import { phaseColor } from './phases'
import {
  availableBlocks,
  blockSessions,
  findClosestSessionToToday,
  groupSessionsByWeek,
  monthGridDates,
  monthStartOf,
  weekStartDayName,
} from './agenda-model'
import { dayName, isoToday, parseIsoDate } from './dates'

export type SessionsView = 'Agenda' | 'Compact' | 'Month'

function countUniqueExercises(session: Session): number {
  const entries = session.exercises.length > 0 ? session.exercises : session.planned_exercises ?? []
  return new Set(entries.map(exercise => exercise.name)).size
}

function exerciseNames(session: Session): string[] {
  const entries = session.exercises.length > 0 ? session.exercises : session.planned_exercises ?? []
  return Array.from(new Set(entries.map(exercise => exercise.name)))
}

function formatDayMonth(dateStr: string): string {
  const date = parseIsoDate(dateStr)
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function isValidIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseIsoDate(value).getTime())
}

function sessionRouteFor(session: Session, sessions: Session[]): string {
  const index = sessions.indexOf(session)
  if (session.id) return `/session/${encodeURIComponent(session.date)}?session=${encodeURIComponent(session.id)}`
  return `/session/${encodeURIComponent(session.date)}/${index >= 0 ? index : 0}`
}

interface RowProps {
  session: Session
  color: string
  sessions: Session[]
  dense?: boolean
}

function SessionRow({ session, color, sessions, dense = false }: RowProps) {
  const colors = useThemeColors()
  const names = exerciseNames(session)
  const preview = names.slice(0, dense ? 2 : 3).join(', ') || 'Rest Day'
  return (
    <Pressable
      accessibilityRole="button"
      testID={`session-row-${session.id ?? session.date}`}
      onPress={() => router.push(sessionRouteFor(session, sessions))}
      style={({ pressed }) => [
        styles.row,
        dense && styles.rowDense,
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
          {formatDayMonth(session.date)}
        </Text>
      </View>
      <View style={styles.rowMain}>
        <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {session.phase?.name || 'Session'}
        </Text>
        <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={1}>
          {preview}
        </Text>
      </View>
      <View style={styles.rowMeta}>
        <Text style={[styles.metaText, { color: colors.textMuted }, tabularNums]}>
          {`${countUniqueExercises(session)} ${t('sessions.exercises')}`}
        </Text>
        {session.session_rpe !== null ? (
          <Text style={[styles.metaText, { color: colors.textMuted }, tabularNums]}>
            {`RPE ${session.session_rpe}`}
          </Text>
        ) : null}
      </View>
      {session.completed ? (
        <View style={[styles.doneBadge, { backgroundColor: colors.accentBlueDim }]}>
          <Text style={[styles.doneText, { color: colors.accent }]}>✓</Text>
        </View>
      ) : null}
    </Pressable>
  )
}

interface WeekGroupProps {
  week: number
  sessions: Session[]
  program: Program
  expanded: boolean
  onToggle: () => void
}

function CompactWeekGroup({ week, sessions, program, expanded, onToggle }: WeekGroupProps) {
  const colors = useThemeColors()
  const first = sessions[0]
  const completedCount = sessions.filter(session => session.completed).length
  const color = first?.phase ? phaseColor(first.phase, program.phases) : '#94a3b8'
  return (
    <View style={[styles.weekCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        testID={`session-week-${week}`}
        onPress={onToggle}
        style={styles.weekHeader}
      >
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{expanded ? '▾' : '▸'}</Text>
        <View style={[styles.weekDot, { backgroundColor: color }]} />
        <Text style={[styles.weekTitle, { color: colors.textPrimary }, tabularNums]}>
          {`${t('sessions.week')} ${week}`}
        </Text>
        {first?.phase?.name ? (
          <Text style={[styles.weekPhase, { color: colors.textSecondary }]} numberOfLines={1}>
            {first.phase.name}
          </Text>
        ) : null}
        <View style={{ flex: 1 }} />
        <Text style={[styles.weekCount, { color: colors.textSecondary }, tabularNums]}>
          {`${completedCount}/${sessions.length}`}
        </Text>
      </Pressable>
      {expanded ? (
        <View style={[styles.weekBody, { borderTopColor: colors.borderSubtle }]}>
          {sessions.map(session => (
            <SessionRow
              key={session.id ?? `${session.date}-${session.week_number}`}
              session={session}
              color={session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8'}
              sessions={sessions}
              dense
            />
          ))}
        </View>
      ) : null}
    </View>
  )
}

interface MonthGridProps {
  monthStart: string
  sessionsByDate: Map<string, Session[]>
  program: Program
  selectedDate: string | null
  onOpenDate: (date: string) => void
}

function MonthGridView({ monthStart, sessionsByDate, program, selectedDate, onOpenDate }: MonthGridProps) {
  const colors = useThemeColors()
  const weekStartDay = weekStartDayName(
    program.meta.blocks?.find(block =>
      String(block.id ?? block.block_id ?? '') === (program.meta.current_block_id ?? 'current'),
    )?.week_start_day,
  )
  const dates = monthGridDates(monthStart, weekStartDay)
  const monthPrefix = monthStart.slice(0, 7)
  const dayHeaders = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
  const weekStartIndex = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].indexOf(weekStartDay)
  const orderedHeaders = [...dayHeaders.slice(weekStartIndex), ...dayHeaders.slice(0, weekStartIndex)]
  return (
    <View style={styles.monthGrid} testID="sessions-month-grid">
      <View style={styles.monthHeaderRow}>
        {orderedHeaders.map(header => (
          <Text key={header} style={[styles.monthHeaderCell, { color: colors.textMuted }]}>
            {header}
          </Text>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, weekIndex) => (
        <View key={weekIndex} style={styles.monthRow}>
          {dates.slice(weekIndex * 7, weekIndex * 7 + 7).map(date => {
            const inMonth = date.startsWith(monthPrefix)
            const daySessions = sessionsByDate.get(date) ?? []
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityLabel={date}
                testID={`month-day-${date}`}
                onPress={() => onOpenDate(date)}
                style={[
                  styles.monthCell,
                  {
                    backgroundColor: inMonth ? colors.bgSurface : colors.bgBase,
                    borderColor: colors.borderSubtle,
                    opacity: inMonth ? 1 : 0.45,
                  },
                  selectedDate === date && { borderColor: colors.accent, borderWidth: 1.5 },
                ]}
              >
                <Text style={[styles.monthDayNumber, { color: inMonth ? colors.textPrimary : colors.textMuted }, tabularNums]}>
                  {Number(date.slice(8, 10))}
                </Text>
                {daySessions.slice(0, 2).map((session, index) => (
                  <View
                    key={session.id ?? index}
                    style={[
                      styles.monthSessionDot,
                      { backgroundColor: session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8' },
                    ]}
                  />
                ))}
                {daySessions.length > 2 ? (
                  <Text style={[styles.monthMore, { color: colors.textMuted }, tabularNums]}>
                    +{daySessions.length - 2}
                  </Text>
                ) : null}
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}

export interface SessionsViewContainerProps {
  testID?: string
}

export function SessionsViewContainer({ testID = 'sessions-view' }: SessionsViewContainerProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { readOnly, refresh: refreshEntry, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [view, setView] = useState<SessionsView>('Agenda')
  const [block, setBlock] = useState('current')
  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(new Set())
  const [monthStart, setMonthStart] = useState(() => monthStartOf(new Date().toISOString().slice(0, 10)))
  const [addOpen, setAddOpen] = useState(false)
  const [newDate, setNewDate] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const reload = useCallback(() => {
    setReloadKey(previous => previous + 1)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setProgram(null)
      setError(false)
      setSelectedDate(null)
      setLoading(true)
      try {
        const result = await fetchProgram()
        if (active) setProgram(result)
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  const openAddSession = useCallback(() => {
    setNewDate(isoToday())
    setCreateError(null)
    setAddOpen(true)
  }, [])

  const closeAddSession = useCallback(() => {
    setAddOpen(false)
  }, [])

  const handleCreateSession = useCallback(async () => {
    if (creating) return
    if (!isValidIsoDate(newDate)) {
      setCreateError(t('sessions.invalidDate'))
      return
    }
    setCreating(true)
    setCreateError(null)
    try {
      const created = await createSession({ date: newDate, day: dayName(newDate), exercises: [] })
      const refreshed = await fetchProgram()
      setProgram(refreshed)
      const positioned = refreshed.sessions.find(session => session.id === created.id) ?? created
      setAddOpen(false)
      router.push(sessionRouteFor(positioned, refreshed.sessions))
    } catch {
      setCreateError(t('sessions.createFailed'))
    } finally {
      setCreating(false)
    }
  }, [creating, newDate])

  const blocks = useMemo(() => availableBlocks(program), [program])
  const effectiveBlock = blocks.includes(block) ? block : (blocks[0] ?? 'current')
  const sessions = useMemo(() => blockSessions(program, effectiveBlock), [program, effectiveBlock])

  const closestWeek = useMemo(() => {
    if (sessions.length === 0) return null
    return findClosestSessionToToday(sessions)?.week_number ?? null
  }, [sessions])

  useEffect(() => {
    if (closestWeek === null) return
    let active = true
    void (async () => {
      if (!active) return
      setExpandedWeeks(previous => {
        if (previous.has(closestWeek)) return previous
        const next = new Set(previous)
        next.add(closestWeek)
        return next
      })
    })()
    return () => { active = false }
  }, [closestWeek])

  const sessionsByDate = useMemo(() => {
    const map = new Map<string, Session[]>()
    for (const session of sessions) {
      map.set(session.date, [...(map.get(session.date) ?? []), session])
    }
    return map
  }, [sessions])

  const weeks = useMemo(() => groupSessionsByWeek(sessions), [sessions])

  const toggleWeek = useCallback((week: number) => {
    setExpandedWeeks(previous => {
      const next = new Set(previous)
      if (next.has(week)) next.delete(week)
      else next.add(week)
      return next
    })
  }, [])

  const openDate = useCallback((date: string) => {
    const daySessions = sessionsByDate.get(date)
    if (!daySessions || daySessions.length === 0) {
      setSelectedDate(null)
      return
    }
    if (daySessions.length === 1) {
      setSelectedDate(null)
      router.push(sessionRouteFor(daySessions[0], program?.sessions ?? []))
      return
    }
    setSelectedDate(previous => (previous === date ? null : date))
  }, [program, sessionsByDate])

  const shiftMonth = useCallback((delta: number) => {
    const start = parseIsoDate(monthStart)
    start.setMonth(start.getMonth() + delta)
    setMonthStart(monthStartOf(
      `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`,
    ))
    setSelectedDate(null)
  }, [monthStart])

  const selectedSessions = selectedDate ? sessionsByDate.get(selectedDate) ?? [] : []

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
            onPress={() => { void refreshEntry(); reload() }}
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
      <View style={[styles.toolbar, { borderBottomColor: colors.borderSubtle }]}>
        <View style={styles.viewSwitcher}>
          {(['Agenda', 'Compact', 'Month'] as SessionsView[]).map(option => {
            const active = view === option
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`sessions-view-${option.toLowerCase()}`}
                onPress={() => setView(option)}
                style={({ pressed }) => [
                  styles.viewSegment,
                  {
                    backgroundColor: active ? colors.accent : colors.bgElevated,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                  {option}
                </Text>
              </Pressable>
            )
          })}
        </View>
        {blocks.length > 1 ? (
          <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
            <Picker<string>
              selectedValue={effectiveBlock}
              onValueChange={setBlock}
              accessibilityLabel={t('sessions.block')}
              testID="sessions-block-picker"
            >
              {blocks.map(value => (
                <Picker.Item key={value} label={value} value={value} />
              ))}
            </Picker>
          </Host>
        ) : null}
      </View>

      {sessions.length === 0 ? (
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaEmpty')}</Text>
        </View>
      ) : view === 'Agenda' ? (
        <ScrollView contentContainerStyle={styles.list} contentInsetAdjustmentBehavior="automatic">
          {Array.from(weeks.entries()).map(([week, weekSessions]) => (
            <View key={week} style={styles.weekGroup}>
              <Text style={[styles.weekHeading, { color: colors.textSecondary }, tabularNums]}>
                {`${t('sessions.week')} ${week}${weekSessions[0]?.phase?.name ? ` · ${weekSessions[0].phase.name}` : ''}`}
              </Text>
              {weekSessions.map(session => (
                <SessionRow
                  key={session.id ?? `${session.date}-${session.week_number}`}
                  session={session}
                  color={session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8'}
                  sessions={sessions}
                />
              ))}
            </View>
          ))}
        </ScrollView>
      ) : view === 'Compact' ? (
        <ScrollView contentContainerStyle={styles.list} contentInsetAdjustmentBehavior="automatic">
          {Array.from(weeks.entries()).map(([week, weekSessions]) => (
            <CompactWeekGroup
              key={week}
              week={week}
              sessions={weekSessions}
              program={program}
              expanded={expandedWeeks.has(week)}
              onToggle={() => toggleWeek(week)}
            />
          ))}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.monthContainer} contentInsetAdjustmentBehavior="automatic">
          <View style={styles.monthNav}>
            <Pressable
              accessibilityRole="button"
              testID="month-prev"
              onPress={() => shiftMonth(-1)}
              style={({ pressed }) => [styles.monthNavButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '700' }}>‹</Text>
            </Pressable>
            <Text style={[styles.monthLabel, { color: colors.textPrimary }, tabularNums]}>
              {parseIsoDate(monthStart).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="month-next"
              onPress={() => shiftMonth(1)}
              style={({ pressed }) => [styles.monthNavButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '700' }}>›</Text>
            </Pressable>
          </View>
          <MonthGridView
            monthStart={monthStart}
            sessionsByDate={sessionsByDate}
            program={program}
            selectedDate={selectedDate}
            onOpenDate={openDate}
          />
          {selectedSessions.length > 1 ? (
            <View style={styles.monthSessions}>
              <Text style={[styles.weekHeading, { color: colors.textSecondary }, tabularNums]}>
                {`${dayName(selectedDate ?? '').slice(0, 3)} · ${formatDayMonth(selectedDate ?? '')}`}
              </Text>
              {selectedSessions.map(session => (
                <SessionRow
                  key={session.id ?? `${session.date}-${session.week_number}`}
                  session={session}
                  color={session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8'}
                  sessions={program.sessions}
                  dense
                />
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
      {!readOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('sessions.addSession')}
          testID="sessions-add-session-fab"
          onPress={openAddSession}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 24, fontWeight: '700', lineHeight: 28 }}>+</Text>
        </Pressable>
      ) : null}
      {addOpen ? (
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>{t('sessions.addSessionTitle')}</Text>
            <Text style={[styles.modalLabel, { color: colors.textMuted }]}>{t('sessions.addSessionDate')}</Text>
            <TextInput
              accessibilityLabel={t('sessions.addSessionDate')}
              testID="sessions-add-session-date"
              value={newDate}
              onChangeText={setNewDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.modalInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
            {createError ? (
              <Text style={{ color: colors.destructive, fontSize: 13 }}>{createError}</Text>
            ) : null}
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                testID="sessions-add-session-cancel"
                disabled={creating}
                onPress={closeAddSession}
                style={({ pressed }) => [
                  styles.modalButton,
                  { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{t('common.cancel')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="sessions-add-session-create"
                disabled={creating}
                onPress={() => { void handleCreateSession() }}
                style={({ pressed }) => [
                  styles.modalButton,
                  { backgroundColor: colors.accent, opacity: creating ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>
                  {creating ? t('sessions.saving') : t('sessions.addSession')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  viewSwitcher: {
    flexDirection: 'row',
    gap: 6,
    flex: 1,
  },
  viewSegment: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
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
  weekCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
  },
  weekDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  weekTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  weekPhase: {
    fontSize: 12,
    flexShrink: 1,
  },
  weekCount: {
    fontSize: 12,
  },
  weekBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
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
  rowDense: {
    minHeight: 56,
  },
  rowDate: {
    width: 56,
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
    gap: 3,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '600',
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
  monthContainer: {
    padding: 16,
    gap: 12,
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  monthNavButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  monthLabel: {
    fontSize: 16,
    fontWeight: '700',
  },
  monthGrid: {
    gap: 6,
  },
  monthSessions: {
    gap: 10,
  },
  monthHeaderRow: {
    flexDirection: 'row',
    gap: 6,
  },
  monthHeaderCell: {
    flex: 1,
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  monthRow: {
    flexDirection: 'row',
    gap: 6,
  },
  monthCell: {
    flex: 1,
    minHeight: 56,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 5,
    gap: 3,
  },
  monthDayNumber: {
    fontSize: 12,
    fontWeight: '600',
  },
  monthSessionDot: {
    width: 100,
    height: 4,
    borderRadius: 2,
    maxWidth: '100%',
  },
  monthMore: {
    fontSize: 9,
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  modalLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  modalInput: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  modalButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
