import type { Program, Session } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, router, Stack, type Href } from 'expo-router'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native'
import { BottomSheet } from '@expo/ui'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { createSession, deleteSession, fetchProgram, rescheduleSession, sessionDateIndex } from './api'
import { useDevicePrefs } from '@/domains/settings'
import { ToolbarButton, ToolbarMenu } from '@/ui/toolbar-actions'
import { blockName } from '@/domains/biometrics'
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
import { dayName, formatIsoDate, isoToday, parseIsoDate } from './dates'

export type SessionsView = 'Agenda' | 'Compact' | 'Month'

const VIEW_OPTIONS: SessionsView[] = ['Agenda', 'Compact', 'Month']

const VIEW_LABEL_KEYS = {
  Agenda: 'settings.viewAgenda',
  Compact: 'settings.viewCompact',
  Month: 'settings.viewMonth',
} as const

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

function sessionRouteFor(session: Session, sessions: Session[]): Href {
  const index = sessionDateIndex(sessions, session)
  if (session.id) return `/session/${encodeURIComponent(session.date)}?session=${encodeURIComponent(session.id)}` as Href
  return `/session/${encodeURIComponent(session.date)}/${index}` as Href
}

interface SessionRowProps {
  session: Session
  color: string
  sessions: Session[]
  dense?: boolean
  onRequestReschedule: (session: Session) => void
  onRequestDelete: (session: Session, sessions: Session[]) => void
}

function SessionRow({ session, color, sessions, dense = false, onRequestReschedule, onRequestDelete }: SessionRowProps) {
  const colors = useThemeColors()
  const names = exerciseNames(session)
  const preview = names.slice(0, dense ? 2 : 3).join(', ') || t('sessions.restDay')
  const href = sessionRouteFor(session, sessions)
  return (
    <Link href={href} asChild testID={`session-row-${session.id ?? session.date}`}>
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.row,
          dense && styles.rowDense,
          { backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : session.completed ? 1 : 0.92 },
        ]}
      >
        <View style={[styles.rowBar, { backgroundColor: color }]} />
        <View style={styles.rowDate}>
          <Text style={[styles.rowDay, { color: colors.textSecondary }, tabularNums]}>
            {dayName(session.date).slice(0, 3).toUpperCase()}
          </Text>
          <Text style={[styles.rowDateSub, { color: colors.textMuted }, tabularNums]}>
            {formatDayMonth(session.date)}
          </Text>
        </View>
        <View style={styles.rowMain}>
          <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={1}>
            {session.phase?.name || t('sessions.fallbackName')}
          </Text>
          <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={1}>
            {preview}
          </Text>
        </View>
        <View style={styles.rowMeta}>
          <View style={[styles.countPill, { backgroundColor: colors.bgElevated }]}>
            <Text style={[styles.metaText, { color: colors.textSecondary }, tabularNums]}>
              {`${countUniqueExercises(session)} ${t('sessions.exercises')}`}
            </Text>
          </View>
          {session.session_rpe != null ? (
            <View style={[styles.countPill, { backgroundColor: colors.bgElevated }]}>
              <Text style={[styles.metaText, { color: colors.textSecondary }, tabularNums]}>
                {`RPE ${session.session_rpe}`}
              </Text>
            </View>
          ) : null}
        </View>
        {session.completed ? (
          <AppIcon ios="checkmark.circle.fill" android="check_circle" size={22} color={colors.statusCompleted} />
        ) : null}
        <Link.Preview style={styles.previewCard}>
          <View style={styles.previewBody}>
            <Text style={[styles.previewPhase, { color: colors.textPrimary }]} numberOfLines={1}>
              {`${session.phase?.name || t('sessions.fallbackName')} · ${formatDayMonth(session.date)}`}
            </Text>
            <Text style={[styles.previewDetail, { color: colors.textSecondary }]} numberOfLines={3}>
              {`${t('sessions.week')} ${session.week_number} · ${preview}`}
            </Text>
            <Text
              style={[
                styles.previewDetail,
                { color: session.completed ? colors.statusCompleted : colors.textMuted },
              ]}
            >
              {session.completed ? t('sessions.statusCompleted') : t('sessions.statusPlanned')}
            </Text>
          </View>
        </Link.Preview>
        <Link.Menu title={t('sessions.rowActions')}>
          <Link.MenuAction icon="arrow.up.right.square" onPress={() => { router.push(href) }}>
            {t('sessions.rowOpen')}
          </Link.MenuAction>
          <Link.MenuAction icon="calendar.badge.clock" onPress={() => { onRequestReschedule(session) }}>
            {t('sessions.rowReschedule')}
          </Link.MenuAction>
          <Link.MenuAction
            icon="trash"
            destructive
            onPress={() => { onRequestDelete(session, sessions) }}
          >
            {t('common.delete')}
          </Link.MenuAction>
        </Link.Menu>
      </Pressable>
    </Link>
  )
}

interface WeekGroupProps {
  week: number
  sessions: Session[]
  program: Program
  expanded: boolean
  onToggle: () => void
  onRequestReschedule: (session: Session) => void
  onRequestDelete: (session: Session, sessions: Session[]) => void
}

function CompactWeekGroup({ week, sessions, program, expanded, onToggle, onRequestReschedule, onRequestDelete }: WeekGroupProps) {
  const colors = useThemeColors()
  const first = sessions[0]
  const completedCount = sessions.filter(session => session.completed).length
  const color = first?.phase ? phaseColor(first.phase, program.phases) : '#94a3b8'
  return (
    <SurfaceCard style={styles.weekCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        testID={`session-week-${week}`}
        onPress={onToggle}
        style={styles.weekHeader}
      >
        <AppIcon
          ios={expanded ? 'chevron.down' : 'chevron.right'}
          android={expanded ? 'expand_more' : 'chevron_right'}
          size={13}
          color={colors.textMuted}
        />
        <View style={[styles.weekDot, { backgroundColor: color }]} />
        <Text style={[styles.weekTitle, { color: colors.textPrimary }, tabularNums]}>
          {`${t('sessions.week')} ${week}`}
        </Text>
        {first?.phase?.name ? (
          <Text style={[styles.weekPhase, { color: colors.textSecondary }]} numberOfLines={1}>
            {first.phase.name}
          </Text>
        ) : null}
        <View style={styles.weekSpacer} />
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
              onRequestReschedule={onRequestReschedule}
              onRequestDelete={onRequestDelete}
            />
          ))}
        </View>
      ) : null}
    </SurfaceCard>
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
                    borderColor: selectedDate === date ? colors.accent : colors.borderSubtle,
                    opacity: inMonth ? 1 : 0.45,
                  },
                  selectedDate === date && { borderWidth: 1.5 },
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

interface DateSheetProps {
  open: boolean
  titleKey: StringKey
  newDate: string
  creating: boolean
  createError: string | null
  confirmLabelKey: StringKey
  onChangeDate: (value: string) => void
  onClose: () => void
  onConfirm: () => void
  confirmTestId: string
}

function DateSheet({
  open,
  titleKey,
  newDate,
  creating,
  createError,
  confirmLabelKey,
  onChangeDate,
  onClose,
  onConfirm,
  confirmTestId,
}: DateSheetProps) {
  const colors = useThemeColors()
  const pickerValue = isValidIsoDate(newDate) ? parseIsoDate(newDate) : parseIsoDate(isoToday())
  return (
      <BottomSheet isPresented={open} onDismiss={onClose} snapPoints={['half']} contentPadding={0} testID={`sessions-${confirmTestId}-sheet`}>
        <View style={[styles.sheetColumn, { gap: 14 }]}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t(titleKey)}</Text>
          <Text style={[styles.sheetLabel, { color: colors.textMuted }]}>{t('sessions.addSessionDate')}</Text>
          <DateTimePicker
            value={pickerValue}
            mode="date"
            onValueChange={(_event, date) => {
              onChangeDate(formatIsoDate(date))
            }}
            testID={`sessions-${confirmTestId}-date`}
          />
          <Text style={[styles.sheetDateValue, { color: colors.accent }, tabularNums]}>{newDate}</Text>
          {createError ? (
            <Text style={[styles.sheetError, { color: colors.destructive }]}>{createError}</Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={styles.sheetAction}>
              <Pressable accessibilityRole="button" testID={`sessions-${confirmTestId}-cancel`} disabled={creating} onPress={onClose} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, opacity: pressed ? 0.7 : 1 }]}>
                <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 15 }}>{t('common.cancel')}</Text>
              </Pressable>
            </View>
            <View style={styles.sheetAction}>
              <Pressable accessibilityRole="button" testID={confirmTestId} disabled={creating} onPress={onConfirm} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.accent, opacity: creating ? 0.5 : pressed ? 0.8 : 1 }]}>
                <Text style={{ color: colors.onAccent, fontWeight: '600', fontSize: 15 }}>{creating ? t('sessions.saving') : t(confirmLabelKey)}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </BottomSheet>
  )
}

export interface SessionsViewContainerProps {
  testID?: string
}

export function SessionsViewContainer({ testID = 'sessions-view' }: SessionsViewContainerProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { defaultSessionsView } = useDevicePrefs()
  const { readOnly, refresh: refreshEntry, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [view, setView] = useState<SessionsView>(() => (defaultSessionsView === 'compact' ? 'Compact' : 'Agenda'))
  const [block, setBlock] = useState('current')
  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(new Set())
  const [monthStart, setMonthStart] = useState(() => monthStartOf(new Date().toISOString().slice(0, 10)))
  const [addOpen, setAddOpen] = useState(false)
  const [newDate, setNewDate] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [rescheduleTarget, setRescheduleTarget] = useState<Session | null>(null)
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

  const requestReschedule = useCallback((session: Session) => {
    setRescheduleTarget(session)
    setNewDate(session.date)
    setCreateError(null)
  }, [])

  const closeReschedule = useCallback(() => {
    setRescheduleTarget(null)
  }, [])

  const handleRescheduleSave = useCallback(async () => {
    const target = rescheduleTarget
    if (!target || !program || creating) return
    if (!isValidIsoDate(newDate)) {
      setCreateError(t('sessions.invalidDate'))
      return
    }
    if (newDate === target.date) {
      setRescheduleTarget(null)
      return
    }
    setCreating(true)
    setCreateError(null)
    try {
      const index = sessionDateIndex(program.sessions, target)
      await rescheduleSession(target.date, index, newDate, dayName(newDate), target.id)
      const refreshed = await fetchProgram()
      setProgram(refreshed)
      setRescheduleTarget(null)
    } catch {
      setCreateError(t('sessions.rescheduleFailed'))
    } finally {
      setCreating(false)
    }
  }, [creating, newDate, program, rescheduleTarget])

  const requestDeleteSession = useCallback((session: Session, sessions: Session[]) => {
    Alert.alert(t('sessions.deleteSessionTitle'), t('sessions.deleteSessionMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteSession(session.date, sessionDateIndex(sessions, session), session.id)
              reload()
            } catch {
              Alert.alert(t('sessions.deleteFailed'))
            }
          })()
        },
      },
    ])
  }, [reload])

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
        <SurfaceCard style={styles.card}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="sessions-retry"
            onPress={() => { void refreshEntry(); reload() }}
            style={({ pressed }) => [styles.retry, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </SurfaceCard>
      </View>
    )
  }

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.Toolbar placement="right">
        {blocks.length > 1 ? (
          <ToolbarMenu
            icon="square.stack.3d.up"
            androidIcon="layers"
            label={t('sessions.block')}
            items={blocks.map(value => ({
              id: value,
              title: value === 'current' ? t('designer.blocks.currentBlock') : blockName(program, value),
              icon: 'square.stack.3d.up',
              androidIcon: 'layers',
            }))}
            onSelect={setBlock}
          />
        ) : null}
        {!readOnly ? (
          <ToolbarButton
            icon="plus"
            androidIcon="add"
            label={t('sessions.addSession')}
            onPress={openAddSession}
          />
        ) : null}
      </Stack.Toolbar>
      <View style={styles.headerBlock}>
        <ReadOnlyBanner />
        <View style={styles.viewSwitcherWrap}>
          <SegmentedControl
            values={VIEW_OPTIONS.map(option => t(VIEW_LABEL_KEYS[option]))}
            selectedIndex={Math.max(0, VIEW_OPTIONS.indexOf(view))}
            tintColor={colors.accent}
            appearance={colorScheme === 'dark' ? 'dark' : 'light'}
            onChange={event => {
              const next = VIEW_OPTIONS[event.nativeEvent.selectedSegmentIndex]
              if (next) setView(next)
            }}
            accessibilityLabel={t('sessions.viewLabel')}
            testID="sessions-view-switcher"
          />
          {blocks.length > 1 ? (
            <Text style={[styles.blockLabel, { color: colors.textSecondary }]} numberOfLines={1}>
              {effectiveBlock === 'current' ? t('designer.blocks.currentBlock') : blockName(program, effectiveBlock)}
            </Text>
          ) : null}
        </View>
      </View>

      {sessions.length === 0 ? (
        <SurfaceCard style={styles.card}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('sessions.agendaEmpty')}</Text>
        </SurfaceCard>
      ) : view === 'Agenda' ? (
        <ScrollView contentContainerStyle={styles.list} contentInsetAdjustmentBehavior="automatic">
          {Array.from(weeks.entries()).map(([week, weekSessions]) => (
            <View key={week} style={styles.weekGroup}>
              <Text style={[styles.weekHeading, { color: colors.textSecondary }, tabularNums]}>
                {`${t('sessions.week')} ${week}`}
              </Text>
              {weekSessions.map(session => (
                <SessionRow
                  key={session.id ?? `${session.date}-${session.week_number}`}
                  session={session}
                  color={session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8'}
                  sessions={program.sessions}
                  onRequestReschedule={requestReschedule}
                  onRequestDelete={requestDeleteSession}
                />
              ))}
            </View>
          ))}
        </ScrollView>
      ) : view === 'Compact' ? (
        <ScrollView contentContainerStyle={styles.list}>
          {Array.from(weeks.entries()).map(([week, weekSessions]) => (
            <CompactWeekGroup
              key={week}
              week={week}
              sessions={weekSessions}
              program={program}
              expanded={expandedWeeks.has(week)}
              onToggle={() => toggleWeek(week)}
              onRequestReschedule={requestReschedule}
              onRequestDelete={requestDeleteSession}
            />
          ))}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.monthContainer}>
          <View style={styles.monthNav}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('sessions.previousMonth')}
              testID="month-prev"
              onPress={() => shiftMonth(-1)}
              style={({ pressed }) => [styles.monthNavButton, { backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 }]}
            >
              <AppIcon ios="chevron.left" android="chevron_left" size={16} color={colors.accent} />
            </Pressable>
            <Text style={[styles.monthLabel, { color: colors.textPrimary }, tabularNums]}>
              {parseIsoDate(monthStart).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('sessions.nextMonth')}
              testID="month-next"
              onPress={() => shiftMonth(1)}
              style={({ pressed }) => [styles.monthNavButton, { backgroundColor: colors.bgSurface, opacity: pressed ? 0.85 : 1 }]}
            >
              <AppIcon ios="chevron.right" android="chevron_right" size={16} color={colors.accent} />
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
                {`${dayName(selectedDate ?? '').slice(0, 3).toUpperCase()} · ${formatDayMonth(selectedDate ?? '')}`}
              </Text>
              {selectedSessions.map(session => (
                <SessionRow
                  key={session.id ?? `${session.date}-${session.week_number}`}
                  session={session}
                  color={session.phase ? phaseColor(session.phase, program.phases) : '#94a3b8'}
                  sessions={program.sessions}
                  dense
                  onRequestReschedule={requestReschedule}
                  onRequestDelete={requestDeleteSession}
                />
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
      <DateSheet
        open={addOpen}
        titleKey="sessions.addSessionTitle"
        newDate={newDate}
        creating={creating}
        createError={createError}
        confirmLabelKey="sessions.addSession"
        onChangeDate={setNewDate}
        onClose={closeAddSession}
        onConfirm={() => { void handleCreateSession() }}
        confirmTestId="sessions-add-session-create"
      />
      <DateSheet
        open={rescheduleTarget !== null}
        titleKey="sessions.rescheduleTitle"
        newDate={newDate}
        creating={creating}
        createError={createError}
        confirmLabelKey="sessions.rowReschedule"
        onChangeDate={setNewDate}
        onClose={closeReschedule}
        onConfirm={() => { void handleRescheduleSave() }}
        confirmTestId="sessions-reschedule-create"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  viewSwitcherWrap: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  list: {
    padding: 16,
    gap: 16,
    paddingBottom: 48,
  },
  headerBlock: {
    paddingTop: 4,
  },
  scrollHeaderInset: {
    paddingTop: 8,
  },
  card: {
    margin: 16,
    gap: 12,
  },
  retry: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  weekGroup: {
    gap: 10,
  },
  blockLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  weekHeading: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  weekCard: {
    padding: 0,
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
  weekSpacer: {
    flex: 1,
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
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 10,
    minHeight: 64,
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    paddingVertical: 10,
    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.08)',
  },
  rowDense: {
    minHeight: 48,
    paddingVertical: 6,
  },
  rowBar: {
    width: 4,
    alignSelf: 'stretch',
    borderRadius: 2,
  },
  rowDate: {
    width: 48,
    gap: 2,
  },
  rowDay: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.4,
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
    fontSize: 15,
    fontWeight: '700',
  },
  preview: {
    fontSize: 12,
  },
  rowMeta: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 4,
  },
  countPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  metaText: {
    fontSize: 11,
    fontWeight: '600',
  },
  previewCard: {
    width: 300,
  },
  previewBody: {
    gap: 6,
    padding: 4,
  },
  previewPhase: {
    fontSize: 16,
    fontWeight: '700',
  },
  previewDetail: {
    fontSize: 13,
    lineHeight: 18,
  },
  monthContainer: {
    padding: 16,
    gap: 12,
    paddingBottom: 48,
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
    borderCurve: 'continuous',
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
    height: 42,
    minHeight: 42,
    borderRadius: 10,
    borderCurve: 'continuous',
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
  sheetColumn: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  sheetDateValue: {
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  sheetError: {
    fontSize: 13,
    fontWeight: '600',
  },
  sheetAction: {
    flex: 1,
  },
})
