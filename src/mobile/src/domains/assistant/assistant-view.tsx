import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native'
import { MenuView } from '@expo/ui/community/menu'
import { t, type StringKey } from '@/i18n/strings'
import { AppIcon } from '@/ui/app-icon'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import {
  cancelJob,
  fetchConversations,
  fetchHistory,
  fetchJob,
  isTerminal,
  pollTurn,
  submitTurn,
  type AssistantConversation,
  type AssistantHistoryTurn,
  type AssistantJob,
  type AssistantModelOverride,
  type AssistantProposal,
  type AssistantScope,
  type AssistantThinkingLevel,
  type AssistantContext,
} from './api'
import { AssistantProposalCard } from './proposal-card'
import { AssistantProgress } from './assistant-progress'

const SCOPES: AssistantScope[] = ['general', 'session-design', 'template-phase', 'goals', 'supplements', 'biometrics', 'research']

const MODEL_OPTIONS: { value: AssistantModelOverride; labelKey: StringKey }[] = [
  { value: '', labelKey: 'assistant.modelAuto' },
  { value: 'pl-light', labelKey: 'assistant.modelLight' },
  { value: 'pl-standard', labelKey: 'assistant.modelMedium' },
  { value: 'pl-strong', labelKey: 'assistant.modelStrong' },
]

const THINKING_OPTIONS: { value: AssistantThinkingLevel; labelKey: StringKey }[] = [
  { value: '', labelKey: 'assistant.thinkingAuto' },
  { value: 'none', labelKey: 'assistant.thinkingNone' },
  { value: 'low', labelKey: 'assistant.thinkingLow' },
  { value: 'medium', labelKey: 'assistant.thinkingMedium' },
  { value: 'high', labelKey: 'assistant.thinkingHigh' },
]

function scopeLabel(scope: AssistantScope): string {
  return t(`assistant.scope.${scope}` as 'assistant.scope.general')
}

function conversationLabel(item: AssistantConversation): string {
  if (item.label) return item.label
  if (item.kind === 'discord') return t('assistant.discordThread', { scope: item.scope })
  return t('assistant.generalChat')
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : t('assistant.loadFailed')
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

export interface AssistantViewProps {
  onApplied?: () => void
  testID?: string
  context?: AssistantContext
}

export function AssistantView({ onApplied, testID = 'assistant-view', context }: AssistantViewProps) {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [scope, setScope] = useState<AssistantScope>(context?.session_date ? 'session-design' : 'general')
  const [conversation, setConversation] = useState<AssistantConversation | null>(null)
  const [conversations, setConversations] = useState<AssistantConversation[] | null>(null)
  const [turns, setTurns] = useState<AssistantHistoryTurn[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState('')
  const [model, setModel] = useState<AssistantModelOverride>('')
  const [thinking, setThinking] = useState<AssistantThinkingLevel>('')
  const [job, setJob] = useState<AssistantJob | null>(null)
  const [sending, setSending] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [conversationsError, setConversationsError] = useState<string | null>(null)
  const applied = useRef(new Set<string>())
  const conversationsActive = useRef(false)
  const historyActive = useRef(false)
  const scroller = useRef<ScrollViewInstance | null>(null)
  const pinned = useRef(true)
  const onAppliedRef = useRef(onApplied)

  const readOnlyConversation = conversation !== null
  const inputDisabled = readOnly || readOnlyConversation
  const triggerDisabled = inputDisabled || sending || (job !== null && !isTerminal(job.status))
  const modelLabel = t(MODEL_OPTIONS.find(option => option.value === model)?.labelKey ?? 'assistant.modelAuto')
  const thinkingLabel = t(THINKING_OPTIONS.find(option => option.value === thinking)?.labelKey ?? 'assistant.thinkingAuto')

  const loadHistory = useCallback(async (targetScope: AssistantScope, conversationId?: string, expand?: string): Promise<AssistantHistoryTurn[]> => {
    const history = await fetchHistory(targetScope, expand, conversationId)
    const ordered = [...history.turns].reverse()
    setTurns(current => ordered.map(turn => ({
      ...turn,
      content: turn.content || current.find(item => item.id === turn.id)?.content,
    })))
    const newest = ordered.at(-1)
    if (newest) {
      setExpanded(current => new Set([...current, newest.id]))
      if (!newest.content) {
        const full = await fetchHistory(targetScope, newest.id, conversationId)
        const found = full.turns.find(item => item.id === newest.id)
        if (found?.content) {
          setTurns(current => current.map(item => (item.id === newest.id ? { ...item, content: found.content } : item)))
        }
      }
    }
    return ordered
  }, [])

  useEffect(() => {
    onAppliedRef.current = onApplied
  }, [onApplied])

  useEffect(() => {
    conversationsActive.current = true
    void (async () => {
      try {
        const items = await fetchConversations()
        if (conversationsActive.current) setConversations(items)
      } catch (error) {
        if (conversationsActive.current) setConversationsError(errorMessage(error))
      }
    })()
    return () => { conversationsActive.current = false }
  }, [])

  useEffect(() => {
    historyActive.current = true
    void (async () => {
      setJob(null)
      setTurns([])
      setHistoryError(null)
      setExpanded(new Set())
      pinned.current = true
      setLoadingHistory(true)
      try {
        const ordered = await loadHistory(scope, conversation?.id)
        if (!historyActive.current) return
        const newest = ordered.at(-1)
        if (newest && !conversation) {
          const active = await fetchJob(newest.id)
          if (historyActive.current && !isTerminal(active.status)) setJob(active)
        }
      } catch (error) {
        if (historyActive.current) setHistoryError(errorMessage(error))
      } finally {
        if (historyActive.current) {
          historyActive.current = false
          setLoadingHistory(false)
        }
      }
    })()
    return () => { historyActive.current = false }
  }, [scope, conversation, loadHistory])

  useEffect(() => {
    if (!job || isTerminal(job.status)) return
    let cancelled = false
    void (async () => {
      try {
        await pollTurn(job.job_id, {
          onUpdate: next => { if (!cancelled) setJob(next) },
          isCancelled: () => cancelled,
        })
        if (!cancelled) await loadHistory(scope, conversation?.id, job.job_id)
      } catch (error) {
        if (!cancelled) setHistoryError(errorMessage(error))
      }
    })()
    return () => { cancelled = true }
  }, [job, scope, conversation, loadHistory])

  useEffect(() => {
    if (!job) return
    const committed = job.proposals.filter(
      proposal => ['committed', 'applied'].includes(proposal.state) && !applied.current.has(proposal.id),
    )
    if (committed.length === 0) return
    for (const proposal of committed) applied.current.add(proposal.id)
    onAppliedRef.current?.()
  }, [job])

  useEffect(() => {
    const node = scroller.current
    if (node && pinned.current) node.scrollToEnd({ animated: false })
  }, [turns, expanded, job])

  const toggleTurn = useCallback(async (turn: AssistantHistoryTurn) => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(turn.id)) {
        next.delete(turn.id)
        return next
      }
      next.add(turn.id)
      return next
    })
    if (turn.content) return
    try {
      const history = await fetchHistory(scope, turn.id, conversation?.id)
      const full = history.turns.find(item => item.id === turn.id)
      if (full?.content) {
        setTurns(current => current.map(item => (item.id === turn.id ? { ...item, content: full.content } : item)))
      }
    } catch (error) {
      setHistoryError(errorMessage(error))
    }
  }, [scope, conversation])

  const send = useCallback(async () => {
    const text = message.trim()
    if (!text || sending || (job && !isTerminal(job.status))) return
    setSending(true)
    setHistoryError(null)
    try {
      const submitted = await submitTurn(scope, text, context ?? {}, {
        model: model || undefined,
        reasoning_effort: thinking || undefined,
      })
      setMessage('')
      setJob(submitted)
    } catch (error) {
      setHistoryError(errorMessage(error))
    } finally {
      setSending(false)
    }
  }, [message, sending, job, scope, context])

  const updateProposal = useCallback((next: AssistantProposal) => {
    setJob(current => (current
      ? { ...current, proposals: current.proposals.map(item => (item.id === next.id ? next : item)) }
      : current))
    setTurns(current => current.map(turn => (turn.content
      ? { ...turn, content: { ...turn.content, proposals: turn.content.proposals?.map(item => (item.id === next.id ? next : item)) } }
      : turn)))
  }, [])

  const stop = useCallback(async () => {
    if (!job) return
    try {
      setJob(await cancelJob(job.job_id))
    } catch (error) {
      setHistoryError(errorMessage(error))
    }
  }, [job])

  const summaryOf = (turn: AssistantHistoryTurn): string =>
    turn.summary || turn.content?.reply?.split('\n').find(line => line.trim()) || t('assistant.turnFallback')

  const running = job !== null && !isTerminal(job.status)
  const jobInHistory = turns.some(turn => turn.id === job?.job_id && isTerminal(turn.status) && turn.content)
  const activity = job?.activity?.length ? job.activity.at(-1)?.label : undefined

  const onScroll = (event: { nativeEvent: { layoutMeasurement: { height: number }; contentSize: { height: number }; contentOffset: { y: number } } }) => {
    const { layoutMeasurement, contentSize, contentOffset } = event.nativeEvent
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 48
  }

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View style={[styles.scopeHeader, { borderBottomColor: colors.borderSubtle }]}>
        <MenuView
          title={t('assistant.scopeLabel')}
          actions={SCOPES.map(option => ({
            id: option,
            title: scopeLabel(option),
            state: scope === option && conversation === null ? ('on' as const) : ('off' as const),
          }))}
          onPressAction={(event: { nativeEvent: { event: string } }) => {
            const next = SCOPES.find(option => option === event.nativeEvent.event)
            if (!next) return
            setConversation(null)
            setScope(next)
          }}
          testID="assistant-scope-menu"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('assistant.scopeLabel')}
            style={({ pressed }) => [
              styles.scopeTrigger,
              { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <AppIcon ios="line.3.horizontal.decrease.circle" android="filter_list" size={16} color={colors.accent} />
            <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
              {scopeLabel(scope)}
            </Text>
            <AppIcon ios="chevron.up.chevron.down" android="unfold_more" size={13} color={colors.textMuted} />
          </Pressable>
        </MenuView>
      </View>

      {conversationsError ? (
        <View style={[styles.banner, { borderColor: colors.destructive }]} testID="assistant-conversations-error">
          <Text style={{ color: colors.destructive, fontSize: 12 }}>{conversationsError}</Text>
        </View>
      ) : null}

      {conversations && conversations.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.conversationList}
          contentContainerStyle={styles.conversationListContent}
        >
          {conversations.map(item => {
            const active = conversation?.id === item.id
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`assistant-conversation-${item.id}`}
                onPress={() => { setConversation(item); setJob(null); setTurns([]); setExpanded(new Set()) }}
                style={({ pressed }) => [
                  styles.conversationRow,
                  { backgroundColor: active ? colors.accentBlueDim : colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.conversationLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                  {conversationLabel(item)}
                </Text>
                <View style={[styles.badge, { backgroundColor: item.kind === 'discord' ? colors.accentBlueDim : colors.bgElevated }]}>
                  <Text style={{ color: item.kind === 'discord' ? colors.accent : colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                    {item.kind === 'discord' ? t('assistant.discordBadge') : t('assistant.generalBadge')}
                  </Text>
                </View>
                <Text style={[styles.conversationDate, { color: colors.textMuted }, tabularNums]}>{formatDate(item.updated_at)}</Text>
              </Pressable>
            )
          })}
        </ScrollView>
      ) : null}

      <ScrollView
        ref={scroller}
        style={styles.history}
        contentContainerStyle={styles.historyContent}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
      >
        {loadingHistory ? (
          <View style={styles.center} testID="assistant-loading">
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : null}
        {historyError ? (
          <View style={[styles.banner, { borderColor: colors.destructive }]} testID="assistant-error">
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{historyError}</Text>
          </View>
        ) : null}
        {!loadingHistory && turns.length === 0 && !historyError ? (
          <Text style={[styles.empty, { color: colors.textSecondary }]} testID="assistant-empty">
            {conversation ? t('assistant.emptyConversation') : t('assistant.empty')}
          </Text>
        ) : null}

        {turns.map(turn => (
          <View
            key={turn.id}
            style={[styles.turnCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
            testID={`assistant-turn-${turn.id}`}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: expanded.has(turn.id) }}
              testID={`assistant-turn-toggle-${turn.id}`}
              onPress={() => { void toggleTurn(turn) }}
            >
              <Text style={[styles.turnSummary, { color: colors.textPrimary }]} numberOfLines={1}>{summaryOf(turn)}</Text>
              <Text style={[styles.turnDate, { color: colors.textMuted }, tabularNums]}>{formatDate(turn.created_at)}</Text>
            </Pressable>
            {expanded.has(turn.id) ? (
              <View style={styles.turnBody}>
                {turn.content ? (
                  <>
                    <Text style={[styles.turnRequest, { color: colors.textPrimary }]}>{turn.content.request}</Text>
                    {turn.id !== job?.job_id || jobInHistory ? (
                      <AssistantProgress progress={turn.content.progress} />
                    ) : null}
                    <Text style={[styles.turnReply, { color: colors.textSecondary }]}>{turn.content.reply}</Text>
                    {turn.id !== job?.job_id || jobInHistory
                      ? turn.content.proposals?.map(proposal => (
                        <AssistantProposalCard
                          key={proposal.id}
                          proposal={proposal}
                          readOnly={readOnly || readOnlyConversation}
                          onChange={updateProposal}
                          onError={setHistoryError}
                          testID={`assistant-proposal-${proposal.id}`}
                        />
                      ))
                      : null}
                  </>
                ) : (
                  <ActivityIndicator size="small" color={colors.accent} />
                )}
                {turn.error ? <Text style={{ color: colors.destructive, fontSize: 12 }}>{turn.error}</Text> : null}
              </View>
            ) : null}
          </View>
        ))}

        {job && !jobInHistory ? (
          <View style={[styles.jobCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]} testID="assistant-job">
            <AssistantProgress progress={job.progress} running={running} activity={activity} />
            {running ? (
              <Pressable
                accessibilityRole="button"
                testID="assistant-stop"
                onPress={() => { void stop() }}
                style={({ pressed }) => [styles.stopButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }}>{t('common.stop')}</Text>
              </Pressable>
            ) : null}
            {job.status === 'cancelled' ? (
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('common.stopped')}</Text>
            ) : null}
            {job.result?.content ? (
              <Text style={[styles.turnReply, { color: colors.textSecondary }]}>{job.result.content}</Text>
            ) : null}
            {job.status === 'failed' && job.error ? (
              <View style={[styles.banner, { borderColor: colors.destructive }]} testID="assistant-job-failed">
                <Text style={{ color: colors.destructive, fontSize: 13 }}>{job.error}</Text>
              </View>
            ) : null}
            {job.status === 'uncertain' ? (
              <View style={[styles.banner, { borderColor: colors.statusSkipped }]} testID="assistant-job-uncertain">
                <Text style={{ color: colors.statusSkipped, fontSize: 13 }}>{t('assistant.uncertain')}</Text>
              </View>
            ) : null}
            {job.proposals.map(proposal => (
              <AssistantProposalCard
                key={proposal.id}
                proposal={proposal}
                readOnly={readOnly || readOnlyConversation}
                onChange={updateProposal}
                onError={setHistoryError}
                testID={`assistant-proposal-${proposal.id}`}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>

      {!readOnlyConversation ? (
        <>
          <View style={styles.controlsRow}>
            <MenuView
              title={t('assistant.modelLabel')}
              actions={MODEL_OPTIONS.map(option => ({
                id: option.value,
                title: t(option.labelKey),
                state: model === option.value ? ('on' as const) : ('off' as const),
              }))}
              onPressAction={(event: { nativeEvent: { event: string } }) => {
                if (triggerDisabled) return
                setModel(event.nativeEvent.event as AssistantModelOverride)
              }}
              testID="assistant-model-menu"
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('assistant.modelLabel')}
                disabled={triggerDisabled}
                style={({ pressed }) => [
                  styles.scopeTrigger,
                  {
                    backgroundColor: colors.bgElevated,
                    borderColor: colors.borderSubtle,
                    opacity: triggerDisabled ? 0.6 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <AppIcon ios="memorychip" android="memory" size={16} color={colors.accent} />
                <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                  {modelLabel}
                </Text>
                <AppIcon ios="chevron.up.chevron.down" android="unfold_more" size={13} color={colors.textMuted} />
              </Pressable>
            </MenuView>
            <MenuView
              title={t('assistant.thinkingLabel')}
              actions={THINKING_OPTIONS.map(option => ({
                id: option.value,
                title: t(option.labelKey),
                state: thinking === option.value ? ('on' as const) : ('off' as const),
              }))}
              onPressAction={(event: { nativeEvent: { event: string } }) => {
                if (triggerDisabled) return
                setThinking(event.nativeEvent.event as AssistantThinkingLevel)
              }}
              testID="assistant-thinking-menu"
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('assistant.thinkingLabel')}
                disabled={triggerDisabled}
                style={({ pressed }) => [
                  styles.scopeTrigger,
                  {
                    backgroundColor: colors.bgElevated,
                    borderColor: colors.borderSubtle,
                    opacity: triggerDisabled ? 0.6 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <AppIcon ios="brain" android="self_improvement" size={16} color={colors.accent} />
                <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                  {thinkingLabel}
                </Text>
                <AppIcon ios="chevron.up.chevron.down" android="unfold_more" size={13} color={colors.textMuted} />
              </Pressable>
            </MenuView>
          </View>
          <View style={[styles.inputRow, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <TextInput
            testID="assistant-input"
            value={message}
            onChangeText={setMessage}
            placeholder={t('assistant.placeholder')}
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={8000}
            editable={!inputDisabled && !sending}
            style={[styles.input, { color: colors.textPrimary }]}
          />
          <Pressable
            accessibilityRole="button"
            testID="assistant-send"
            disabled={inputDisabled || sending || !message.trim() || running}
            onPress={() => { void send() }}
            style={({ pressed }) => [
              styles.sendButton,
              { backgroundColor: colors.accent, opacity: inputDisabled || sending || !message.trim() || running ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            {sending ? (
              <ActivityIndicator color={colors.onAccent} />
            ) : (
              <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: '700' }}>{t('common.send')}</Text>
            )}
          </Pressable>
        </View>
        </>
      ) : null}
      {readOnlyConversation ? (
        <Text style={[styles.readOnlyNote, { color: colors.textMuted }]}>{t('assistant.readOnlyConversation')}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
    gap: 10,
  },
  scopeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scopeTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  scopeBar: {
    flexGrow: 0,
  },
  scopeBarContent: {
    gap: 8,
    paddingRight: 16,
  },
  scopeChip: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  banner: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  conversationList: {
    flexGrow: 0,
  },
  conversationListContent: {
    gap: 8,
    paddingRight: 16,
  },
  conversationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: 280,
  },
  conversationLabel: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  badge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  conversationDate: {
    fontSize: 11,
  },
  history: {
    flex: 1,
  },
  historyContent: {
    gap: 8,
    paddingBottom: 8,
  },
  center: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  empty: {
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 16,
  },
  turnCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 6,
  },
  turnSummary: {
    fontSize: 13,
    fontWeight: '600',
  },
  turnDate: {
    fontSize: 11,
    marginTop: 2,
  },
  turnBody: {
    gap: 8,
    marginTop: 4,
  },
  turnRequest: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  turnReply: {
    fontSize: 13,
    lineHeight: 19,
  },
  jobCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  stopButton: {
    minHeight: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    fontSize: 14,
    lineHeight: 19,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 4,
  },
  sendButton: {
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  readOnlyNote: {
    fontSize: 12,
    textAlign: 'center',
  },
})
