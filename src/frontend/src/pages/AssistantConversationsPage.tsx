import { useEffect, useState } from 'react'
import { Alert, Button as MantineButton, Drawer, Group } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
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
  const [threadsOpen, setThreadsOpen] = useState(false)
  const isNarrow = useMediaQuery('(max-width: 767px)')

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

  const navigation = (
    <nav className="assistant-sidebar" aria-label={t('assistant.conversations')}>
      <h1>{t('assistant.title')}</h1>
      <select aria-label={t('assistant.conversations')} value={selected} onChange={event => setSelected(event.target.value)}>
        {conversations.map(item => <option key={item.id} value={item.id}>{item.id ? 'Discord · ' : ''}{item.label}</option>)}
      </select>
      <div className="assistant-conversations">
        {conversations.map(item => (
          <Button key={item.id} color="secondary" variant="ghost" pill={false} selected={item.id === selected}
            aria-current={item.id === selected ? 'true' : undefined} title={item.label} onClick={() => { setSelected(item.id); setThreadsOpen(false) }}>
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
  )

  return (
    <AssistantSurface className="assistant-workspace">
      {isNarrow ? (
        <>
          <Group p="sm">
            <MantineButton size="xs" variant="light" leftSection={<MessageSquare size={14} />} onClick={() => setThreadsOpen(true)} data-testid="assistant-threads-toggle">
              {t('assistant.conversations')}
            </MantineButton>
          </Group>
          <Drawer opened={threadsOpen} onClose={() => setThreadsOpen(false)} position="left" size="85%" title={t('assistant.title')} data-testid="assistant-threads-drawer">
            {navigation}
          </Drawer>
        </>
      ) : navigation}
      <div className="assistant-general" hidden={!!selected}>
        <AssistantChat scope="general" context={{}} opened={!selected} readOnly={readOnly} />
      </div>
      {selected && <AssistantChat key={selected} scope="general" context={{}} conversationId={selected} readOnly={readOnly} />}
    </AssistantSurface>
  )
}
