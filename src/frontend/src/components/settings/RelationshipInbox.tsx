import { useCallback, useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Collapse, Group, Loader, MultiSelect, Select, SegmentedControl, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/auth/AuthProvider'
import {
  cancelRelationshipApi,
  listNotificationsApi,
  listRelationshipsApi,
  markNotificationsReadApi,
  respondRelationshipApi,
  revokeRelationshipApi,
  type RelationshipRequest,
} from '@/api/relationships'
import { fetchUserCompetitions } from '@/api/client'

const DOMAIN_LABELS: Record<string, string> = {
  profile: 'Profile',
  program: 'Program',
  sessions: 'Sessions',
  competition: 'Competitions',
  federation: 'Federations',
  glossary: 'Exercise Library',
  goals: 'Goals',
  calculations: 'Calculators',
  performance: 'Maxes',
  'weight-log': 'Bodyweight Log',
  templates: 'Templates',
  imports: 'Imports',
  'lift-profiles': 'Lift Profiles',
  analytics: 'Analysis',
  videos: 'Videos',
}

const PERMISSION_OPTIONS = Object.entries(DOMAIN_LABELS).flatMap(([domain, label]) => [
  { value: `${domain}:read`, label: `${label} (view)` },
  { value: `${domain}:write`, label: `${label} (edit)` },
])

function formatPermission(permission: string): string {
  const [domain, action] = permission.split(':')
  const label = DOMAIN_LABELS[domain] ?? domain.replace(/[-_]/g, ' ')
  if (action === 'read') return `${label} (view)`
  if (action === 'write') return `${label} (edit)`
  return label
}

function formatRole(role: string): string {
  if (role === 'peer') return 'Teammate'
  return role.charAt(0).toUpperCase() + role.slice(1)
}

type View = 'received' | 'sent' | 'history'

function RequestCard({ item, view, competitions, currentRelationships, onChanged }: { item: RelationshipRequest; view: View; competitions: Array<{ master_id: string; name: string; start_date: string }>; currentRelationships: RelationshipRequest[]; onChanged: () => void }) {
  const { t } = useTranslation()
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<'read' | 'write'>('write')
  const [permissions, setPermissions] = useState<string[]>([])
  const [tied, setTied] = useState<string[]>([])
  const [replacementId, setReplacementId] = useState<string | null>(null)
  const act = async (action: 'approve' | 'reject' | 'cancel' | 'revoke') => {
    setWorking(true)
    setError(null)
    try {
      if (action === 'approve' || action === 'reject') await respondRelationshipApi(item.relationship_id, action, action === 'approve' && item.request_direction === 'coach_to_athlete' ? { scope, permissions, tied_competition_ids: tied, ...(replacementId ? { replace_current_relationship_id: replacementId } : {}) } : {})
      else if (action === 'cancel') await cancelRelationshipApi(item.relationship_id)
      else await revokeRelationshipApi(item.relationship_id)
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update invite')
    } finally {
      setWorking(false)
    }
  }
  const pending = item.state === 'pending'
  const directionLabel = item.request_direction === 'coach_to_athlete'
    ? `${formatRole(item.relationship_type)} requested access`
    : `Athlete invited ${formatRole(item.relationship_type).toLowerCase()}`
  const [sectionsOpen, setSectionsOpen] = useState(false)
  const linkedMeetNames = item.tied_competition_ids.map((id) => {
    const competition = competitions.find((entry) => entry.master_id === id)
    if (!competition) return 'Linked meet'
    return `${competition.name} (${competition.start_date})`
  })
  const allowedDomains = new Set(item.permissions.map((permission) => permission.split(':')[0]))
  const hasWritePermission = item.permissions.some((permission) => permission.endsWith(':write'))
  const allowedSummary = `${allowedDomains.size} domains · ${hasWritePermission ? 'Read/Write' : 'Read'}`

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between">
          <Group gap="xs">
            <Badge>{formatRole(item.relationship_type)}</Badge>
            <Badge color={item.state === 'approved' ? 'green' : item.state === 'pending' ? 'yellow' : 'gray'}>{item.state}</Badge>
          </Group>
          <Text size="xs" c="dimmed">{new Date(item.created_at).toLocaleDateString()}</Text>
        </Group>
        <Text size="sm" fw={500}>{item.athlete_display_name || 'Athlete'}</Text>
        <Text size="xs" c="dimmed">{directionLabel}</Text>
        {item.permissions.length > 0 && (
          <Stack gap={4}>
            <Group gap={6} onClick={() => setSectionsOpen((current) => !current)} style={{ cursor: 'pointer' }} data-testid={`allowed-sections-toggle-${item.relationship_id}`}>
              <Text size="xs" c="dimmed">Allowed sections</Text>
              <Badge size="xs" variant="light">{allowedSummary}</Badge>
              <Text size="xs" c="dimmed">{sectionsOpen ? 'Hide' : 'Show'}</Text>
            </Group>
            <Collapse expanded={sectionsOpen}>
              <Text size="xs" c="dimmed">{item.permissions.map(formatPermission).join(', ')}</Text>
            </Collapse>
          </Stack>
        )}
        {linkedMeetNames.length > 0 && <Text size="xs" c="dimmed">Linked meets: {linkedMeetNames.join(', ')}</Text>}
        {item.note && <Text size="xs">“{item.note}”</Text>}
        {error && <Alert color="red">{error}</Alert>}
        {pending && view === 'received' && item.request_direction === 'coach_to_athlete' && <><Select label={t('sharing.authorizedScope')} data={[{ value: 'read', label: t('sharing.readOnly') }, { value: 'write', label: t('sharing.readAndWrite') }]} value={scope} onChange={value => setScope((value as 'read' | 'write') || 'write')} /><MultiSelect label={t('sharing.authorizedPermissions')} data={PERMISSION_OPTIONS} value={permissions} onChange={setPermissions} searchable /><MultiSelect label={t('sharing.linkedMeets')} data={competitions.map(competition => ({ value: competition.master_id, label: `${competition.name} (${competition.start_date})` }))} value={tied} onChange={setTied} searchable />{currentRelationships.length > 0 && <Select label={t('sharing.replaceLabel')} placeholder={t('sharing.replacePlaceholder')} data={currentRelationships.map(current => ({ value: current.relationship_id, label: `${formatRole(current.relationship_type)} · ${current.expires_at ? `expires ${new Date(current.expires_at).toLocaleDateString()}` : 'no expiry'}` }))} value={replacementId} onChange={setReplacementId} clearable />}</>}
        {pending && view === 'received' && <Group><Button size="xs" loading={working} onClick={() => act('approve')}>{t('sharing.approve')}</Button><Button size="xs" color="red" variant="light" loading={working} onClick={() => act('reject')}>{t('sharing.reject')}</Button></Group>}
        {pending && view === 'sent' && <Button size="xs" variant="light" loading={working} onClick={() => act('cancel')}>{t('sharing.cancelRequest')}</Button>}
        {item.state === 'approved' && view === 'received' && <Button size="xs" color="red" variant="light" loading={working} onClick={() => act('revoke')} w="fit-content">{t('sharing.revoke')}</Button>}
      </Stack>
    </Card>
  )
}

export function RelationshipInbox() {
  const { t } = useTranslation()
  const { user, person_pk } = useAuth()
  const [view, setView] = useState<View>('received')
  const [data, setData] = useState<{ sent: RelationshipRequest[]; received: RelationshipRequest[]; history: RelationshipRequest[] }>({ sent: [], received: [], history: [] })
  const [notifications, setNotifications] = useState<Array<{ notification_id: string; kind: string; payload?: Record<string, unknown>; read_at: string | null; created_at: string }>>([])
  const [competitions, setCompetitions] = useState<Array<{ master_id: string; name: string; start_date: string }>>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError(null)
    try {
      const [relationships, inbox] = await Promise.all([listRelationshipsApi(), listNotificationsApi()])
      setData(relationships)
      setNotifications(inbox.notifications)
      setCompetitions(await fetchUserCompetitions().catch(() => []))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load invites') } finally { setLoading(false) }
  }, [user])
  useEffect(() => { void load() }, [load])
  if (!user) return null
  const items = data[view]
  const currentRelationships = data.history.filter(item => item.state === 'approved' && item.active && item.relationship_type !== 'peer')
  return (
    <Stack gap="sm">
      <SegmentedControl value={view} onChange={(value) => setView(value as View)} data={[{ value: 'received', label: t('sharing.received') }, { value: 'sent', label: t('sharing.sent') }, { value: 'history', label: t('sharing.history') }]} fullWidth />
      {error && <Alert color="red" withCloseButton onClose={() => setError(null)}>{error}</Alert>}
      {notifications.some(notification => !notification.read_at) && <Card withBorder padding="sm"><Group justify="space-between"><Text size="sm" fw={600}>{t('sharing.notifications')}</Text><Button size="xs" variant="light" onClick={() => markNotificationsReadApi(notifications.filter(notification => !notification.read_at).map(notification => notification.notification_id)).then(() => void load())}>{t('sharing.markAllRead')}</Button></Group><Stack gap={2}>{notifications.filter(notification => !notification.read_at).slice(0, 5).map(notification => <Text size="xs" key={notification.notification_id}>{typeof notification.payload?.message === 'string' ? notification.payload.message : notification.kind.replace(/_/g, ' ')} · {new Date(notification.created_at).toLocaleString()}</Text>)}</Stack></Card>}
      {loading ? <Loader size="sm" /> : items.length === 0 ? <Text size="sm" c="dimmed">{t('sharing.noRequests')}</Text> : items.map((item) => <RequestCard key={item.relationship_id} item={item} competitions={competitions} currentRelationships={currentRelationships.filter(current => current.athlete_mapped_pk === item.athlete_mapped_pk && current.relationship_type === item.relationship_type && current.relationship_id !== item.relationship_id)} view={view === 'history' ? (item.recipient_person_pk === person_pk ? 'received' : 'sent') : view} onChanged={() => void load()} />)}
    </Stack>
  )
}
