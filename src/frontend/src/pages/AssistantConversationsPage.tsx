import { useEffect, useState } from 'react'
import { Alert } from '@mantine/core'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { MessageSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { fetchConversations, onHistoryChanged, type AssistantConversation } from '@/api/assistant'
import { useAuth } from '@/auth/AuthProvider'
import AssistantChat from '@/components/assistant/AssistantChat'
import AssistantSurface from '@/components/assistant/AssistantSurface'

export default function AssistantConversationsPage() {
  const { t } = useTranslation()
  const { readOnly } = useAuth()
  const [items, setItems] = useState<AssistantConversation[]>([])
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState('')

  useEffect(() => {
    let active = true
    const refresh = () => fetchConversations().then(items => {
      if (active) {
        setItems(items)
        setFailed(false)
      }
    }).catch(() => { if (active) setFailed(true) })
    void refresh()
    const unsubscribe = onHistoryChanged('general', refresh)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const general = items.find(item => item.kind === 'web')
  const conversations = [
    { id: '', label: t('assistant.general'), detail: general?.label, date: general?.updated_at },
    ...items.filter(item => item.kind === 'discord').map(item => ({
      id: item.id, label: item.label || item.scope, detail: 'Discord', date: item.updated_at,
    })),
  ]

  return (
    <AssistantSurface className="assistant-workspace">
      <nav className="assistant-sidebar" aria-label={t('assistant.conversations')}>
        <h1>{t('assistant.title')}</h1>
        <select aria-label={t('assistant.conversations')} value={selected} onChange={event => setSelected(event.target.value)}>
          {conversations.map(item => <option key={item.id} value={item.id}>{item.id ? 'Discord · ' : ''}{item.label}</option>)}
        </select>
        <div className="assistant-conversations">
          {conversations.map(item => (
            <Button key={item.id} color="secondary" variant="ghost" pill={false} selected={item.id === selected}
              aria-current={item.id === selected ? 'true' : undefined} title={item.label} onClick={() => setSelected(item.id)}>
              <MessageSquare aria-hidden="true" />
              <span className="assistant-conversation-label">
                <strong>{item.label}</strong>
                {(item.detail || item.date) && <small>{[item.detail, item.date && new Date(item.date).toLocaleDateString()].filter(Boolean).join(' · ')}</small>}
              </span>
            </Button>
          ))}
        </div>
        {failed && <Alert role="alert" color="red">{t('assistant.conversationsError')}</Alert>}
      </nav>
      <div className="assistant-general" hidden={!!selected}>
        <AssistantChat scope="general" context={{}} opened={!selected} readOnly={readOnly} />
      </div>
      {selected && <AssistantChat key={selected} scope="general" context={{}} conversationId={selected} readOnly={readOnly} />}
    </AssistantSurface>
  )
}
