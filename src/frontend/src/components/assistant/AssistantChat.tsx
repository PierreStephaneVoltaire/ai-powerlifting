import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Drawer, Loader, Alert } from '@mantine/core'
import { MessageCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  errorMessage,
  cancelJob,
  clearConversation,
  notifyHistoryChanged,
  onHistoryChanged,
  fetchHistory,
  fetchJob,
  isTerminal,
  pollTurn,
  submitTurn,
  type AssistantContext,
  type AssistantHistoryTurn,
  type AssistantJob,
  type AssistantModelOverride,
  type AssistantProposal,
  type AssistantScope,
  type AssistantThinkingLevel,
} from '@/api/assistant'
import AssistantSurface from './AssistantSurface'
import AssistantComposer from './AssistantComposer'
import ProposalCard from './ProposalCard'
import AssistantProgress from './AssistantProgress'
import { refreshAssistantData } from './refreshAssistantData'
import { requestPartition } from '@/api/context'

const AssistantReply = lazy(() => import('./AssistantReply'))

const OVERRIDE_STORAGE_KEY = 'pl-assistant-overrides'

const MODEL_ALLOWLIST: AssistantModelOverride[] = ['', 'pl-light', 'pl-standard', 'pl-strong']
const THINKING_ALLOWLIST: AssistantThinkingLevel[] = ['', 'none', 'low', 'medium', 'high']

function loadOverrides(): { model: AssistantModelOverride; thinking: AssistantThinkingLevel } {
  try {
    const raw = localStorage.getItem(OVERRIDE_STORAGE_KEY)
    if (!raw) return { model: '', thinking: '' }
    const parsed = JSON.parse(raw)
    return {
      model: MODEL_ALLOWLIST.includes(parsed?.model) ? parsed.model : '',
      thinking: THINKING_ALLOWLIST.includes(parsed?.thinking) ? parsed.thinking : '',
    }
  } catch {
    return { model: '', thinking: '' }
  }
}

function saveOverrides(model: AssistantModelOverride, thinking: AssistantThinkingLevel): void {
  try {
    localStorage.setItem(OVERRIDE_STORAGE_KEY, JSON.stringify({ model, thinking }))
  } catch {}
}

interface AssistantChatProps {
  opened?: boolean
  onClose?: () => void
  scope: AssistantScope
  context: AssistantContext
  readOnly?: boolean
  conversationId?: string
  onApplied?: () => Promise<void>
}

export default function AssistantChat({ opened = true, onClose, scope, context, readOnly, conversationId, onApplied }: AssistantChatProps) {
  const { t } = useTranslation()
  const [turns, setTurns] = useState<AssistantHistoryTurn[]>([])
  const [loading, setLoading] = useState(true)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [message, setMessage] = useState('')
  const saved = loadOverrides()
  const [model, setModel] = useState<AssistantModelOverride>(saved.model)
  const [thinking, setThinking] = useState<AssistantThinkingLevel>(saved.thinking)
  const [job, setJob] = useState<AssistantJob | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const applied = useRef(new Set<string>())
  const refreshing = useRef(Promise.resolve())
  const onAppliedRef = useRef(onApplied)
  onAppliedRef.current = onApplied
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  const loadHistory = useCallback(async () => {
    const history = await fetchHistory(scope, 'all', conversationId)
    return history.turns.reverse()
  }, [scope, conversationId])

  useEffect(() => {
    if (conversationId) return
    return onHistoryChanged(scope, () => {
      setJob(null)
      setTurns([])
      setHistoryVersion(value => value + 1)
    })
  }, [scope, conversationId])

  useEffect(() => {
    if (!opened) return
    let cancelled = false
    setLoading(true)
    setError(null)
    pinned.current = true
    void (async () => {
      const history = await loadHistory()
      if (cancelled) return
      setTurns(history)
      const newest = history.at(-1)
      if (newest && !conversationId) {
        const latest = await fetchJob(newest.id)
        if (!cancelled) setJob(latest)
      }
    })().catch(err => { if (!cancelled) setError(errorMessage(err)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [opened, loadHistory, conversationId, historyVersion])

  useEffect(() => {
    if (!job || isTerminal(job.status)) return
    let cancelled = false
    void pollTurn(job.job_id, (next) => { if (!cancelled) setJob(next) }, () => cancelled)
      .then(async final => {
        if (cancelled) return
        if (final.status === 'succeeded' && final.compact) {
          notifyHistoryChanged(scope)
          return
        }
        const history = await loadHistory()
        if (!cancelled) setTurns(history)
      })
      .catch((err) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [job?.job_id, loadHistory])

  useEffect(() => {
    const committed = job?.proposals.filter((proposal) => ['committed', 'applied'].includes(proposal.state) && !applied.current.has(proposal.id)) || []
    if (!committed.length) return
    committed.forEach((proposal) => applied.current.add(proposal.id))
    const partition = requestPartition()
    refreshing.current = refreshing.current.then(async () => {
      if (partition !== requestPartition()) return
      await refreshAssistantData()
      if (partition === requestPartition()) await onAppliedRef.current?.()
    }).catch((err) => {
      committed.forEach((proposal) => applied.current.delete(proposal.id))
      setError(`Change applied, but refreshing the page failed: ${errorMessage(err)}`)
    })
  }, [job])

  const running = job !== null && !isTerminal(job.status)

  const onModelChange = useCallback((next: AssistantModelOverride) => {
    setModel(next)
    saveOverrides(next, thinking)
  }, [thinking])

  const onThinkingChange = useCallback((next: AssistantThinkingLevel) => {
    setThinking(next)
    saveOverrides(model, next)
  }, [model])

  const send = async () => {
    const text = message.trim()
    if (!text || readOnly || conversationId || running || sending || loading) return
    if (text === '/clear' && !window.confirm(t('assistant.confirmClear'))) return
    pinned.current = true
    setSending(true)
    setError(null)
    try {
      if (text === '/clear') {
        await clearConversation(scope)
        setMessage('')
        notifyHistoryChanged(scope)
        return
      }
      const submitted = await submitTurn(scope, text, context, {
        model: model || undefined,
        reasoning_effort: thinking || undefined,
      })
      setMessage('')
      if (submitted.compact && submitted.status === 'succeeded') {
        notifyHistoryChanged(scope)
        return
      }
      setTurns(current => [...current, {
        id: submitted.job_id, status: submitted.status, created_at: new Date().toISOString(),
        summary: '', content: { request: text, reply: '' },
      }])
      setJob(submitted)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  const updateProposal = (next: AssistantProposal, turnId?: string) => {
    setJob((current) => (current ? { ...current, proposals: current.proposals.map((item) => (item.id === next.id ? next : item)) } : current))
    setTurns((current) => current.map((turn) => turn.content ? { ...turn, content: { ...turn.content, proposals: turn.content.proposals?.map((item) => item.id === next.id ? next : item) } } : turn))
    if (turnId && turnId !== job?.job_id) void fetchJob(turnId).then(setJob).catch((err) => setError(errorMessage(err)))
  }

  useEffect(() => {
    const node = scroller.current
    if (node && pinned.current) node.scrollTop = node.scrollHeight
  }, [turns, loading, job])

  const onScroll = () => {
    const node = scroller.current
    if (node) pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48
  }

  const stop = async () => {
    if (!job) return
    try {
      setJob(await cancelJob(job.job_id))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const panel = (
    <AssistantSurface className="assistant-chat">
      <div className="assistant-transcript" ref={scroller} onScroll={onScroll}>
        {loading && <Loader size="sm" className="assistant-empty" aria-label={t('assistant.loading')} />}
        {!loading && !error && turns.length === 0 && (
          <div className="assistant-empty">
            <MessageCircle aria-hidden="true" size={28} />
            <p>{t(conversationId ? 'assistant.discordEmpty' : 'assistant.empty')}</p>
          </div>
        )}
        <div className="assistant-thread" aria-label={t('assistant.title')} role="log" aria-busy={loading} aria-relevant="additions">
          {turns.map(turn => {
            const live = job?.job_id === turn.id ? job : null
            const content = turn.content
            const reply = live?.result?.content || content?.reply
            const failure = live?.error || turn.error
            return (
              <article key={turn.id} className="assistant-turn">
                {content?.request && <p className="assistant-user-message" aria-label={t('assistant.you')}>{content.request}</p>}
                <div className="assistant-answer" aria-label={t('assistant.title')}>
                  <AssistantProgress progress={live?.progress ?? content?.progress} running={!!live && running} activity={live?.activity?.at(-1)?.label} />
                  {reply && <Suspense fallback={<p>{reply}</p>}><AssistantReply text={reply} /></Suspense>}
                  {(live?.status ?? turn.status) === 'cancelled' && <span role="status">{t('common.stopped')}</span>}
                  {failure && <Alert color="red" role="alert">{failure}</Alert>}
                  {(live?.proposals ?? content?.proposals)?.map(proposal => (
                    <ProposalCard key={proposal.id} proposal={proposal} readOnly={readOnly} onChange={next => updateProposal(next, turn.id)} />
                  ))}
                </div>
              </article>
            )
          })}
        </div>
        {error && <Alert color="red" role="alert">{error}</Alert>}
      </div>
      {!conversationId && <AssistantComposer value={message} onChange={setMessage} onSend={send} onStop={stop}
        disabled={readOnly || loading} sending={sending} running={running}
        model={model} thinking={thinking} onModelChange={onModelChange} onThinkingChange={onThinkingChange} />}
    </AssistantSurface>
  )

  if (!onClose) return panel
  return (
    <Drawer opened={opened} onClose={onClose} position="right" size="min(48rem, 100vw)"
      title={t('assistant.title')} closeButtonProps={{ 'aria-label': t('common.close') }}
      classNames={{ content: 'assistant-drawer', body: 'assistant-drawer-body' }}>
      {panel}
    </Drawer>
  )
}
