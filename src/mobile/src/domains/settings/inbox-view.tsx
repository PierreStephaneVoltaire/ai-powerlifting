import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { fetchUserCompetitions } from '@/domains/competitions'
import {
  cancelRelationshipApi,
  listNotificationsApi,
  listRelationshipsApi,
  markNotificationsReadApi,
  respondRelationshipApi,
  revokeRelationshipApi,
  type RelationshipNotification,
  type RelationshipRequest,
  type RelationshipsResponse,
} from '@/domains/settings/relationships-api'
import {
  ErrorNote,
  FieldLabel,
  FormCard,
  LoadingRow,
  PrimaryButton,
  SegmentedPicker,
  StatusPill,
} from '@/domains/settings/form-controls'

type InboxTab = 'received' | 'sent' | 'history'

const PERMISSION_DOMAINS: [string, string][] = [
  ['profile', 'settings.permission.profile'],
  ['program', 'settings.permission.program'],
  ['sessions', 'settings.permission.sessions'],
  ['competition', 'settings.permission.competition'],
  ['federation', 'settings.permission.federation'],
  ['glossary', 'settings.permission.glossary'],
  ['goals', 'settings.permission.goals'],
  ['calculations', 'settings.permission.calculations'],
  ['performance', 'settings.permission.performance'],
  ['weight-log', 'settings.permission.weightLog'],
  ['templates', 'settings.permission.templates'],
  ['imports', 'settings.permission.imports'],
  ['lift-profiles', 'settings.permission.liftProfiles'],
  ['analytics', 'settings.permission.analytics'],
  ['videos', 'settings.permission.videos'],
]

const PERMISSION_LABELS = new Map(PERMISSION_DOMAINS.map(([domain, key]) => [domain, key]))

function permissionLabel(permission: string): string {
  const [domain, action] = permission.split(':')
  const key = PERMISSION_LABELS.get(domain)
  const label = key ? t(key as Parameters<typeof t>[0]) : domain
  if (action === 'read') return `${label} · ${t('settings.permission.view')}`
  if (action === 'write') return `${label} · ${t('settings.permission.edit')}`
  return label
}

function roleLabel(type: RelationshipRequest['relationship_type']): string {
  if (type === 'coach') return t('roster.type.coach')
  if (type === 'handler') return t('roster.type.handler')
  return t('roster.type.peer')
}

function stateLabel(state: string): string {
  if (state === 'pending') return t('inbox.statePending')
  if (state === 'approved') return t('inbox.stateApproved')
  if (state === 'rejected') return t('inbox.stateRejected')
  if (state === 'cancelled') return t('inbox.stateCancelled')
  if (state === 'revoked') return t('inbox.stateRevoked')
  return state
}

function stateTone(state: string): 'success' | 'warning' | 'muted' | 'danger' {
  if (state === 'approved') return 'success'
  if (state === 'pending') return 'warning'
  if (state === 'rejected' || state === 'revoked') return 'danger'
  return 'muted'
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString()
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString()
}

export interface InboxViewProps {
  testID?: string
}

export function InboxView({ testID = 'inbox-view' }: InboxViewProps) {
  const colors = useThemeColors()
  const { personPk, refresh } = useEntry()
  const [tab, setTab] = useState<InboxTab>('received')
  const [data, setData] = useState<RelationshipsResponse | null>(null)
  const [notifications, setNotifications] = useState<RelationshipNotification[]>([])
  const [competitionOptions, setCompetitionOptions] = useState<{ master_id: string; name: string; start_date: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [relationships, inbox] = await Promise.all([
        listRelationshipsApi(),
        listNotificationsApi().catch(() => ({ notifications: [] as RelationshipNotification[], total: 0 })),
      ])
      setData(relationships)
      setNotifications(inbox.notifications)
      const needsCompetitions = relationships.received.some(
        item => item.state === 'pending' && item.request_direction === 'coach_to_athlete',
      )
      if (needsCompetitions) {
        const competitions = await fetchUserCompetitions().catch(() => [])
        setCompetitionOptions(
          competitions.map(item => ({ master_id: item.master_id, name: item.name, start_date: item.start_date })),
        )
      }
    } catch {
      setError(t('inbox.loadFailed'))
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

  const unread = useMemo(() => notifications.filter(item => !item.read_at), [notifications])

  const items = useMemo(() => {
    if (!data) return []
    if (tab === 'history') return data.history
    return data[tab]
  }, [data, tab])

  const currentRelationships = useMemo(
    () =>
      (data?.history ?? []).filter(
        item => item.state === 'approved' && item.active && item.relationship_type !== 'peer',
      ),
    [data],
  )

  const markAllRead = useCallback(async () => {
    if (unread.length === 0) return
    try {
      await markNotificationsReadApi(unread.map(item => item.notification_id))
      await load()
    } catch {
      setError(t('inbox.markReadFailed'))
    }
  }, [unread, load])

  const onChanged = useCallback(async () => {
    await load()
    void refresh()
  }, [load, refresh])

  if (loading && !data) {
    return (
      <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <LoadingRow />
      </View>
    )
  }

  return (
    <ScrollView testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <ErrorNote message={error} />
      <FormCard title={t('inbox.title')} testID="inbox-tabs">
        <SegmentedPicker<InboxTab>
          value={tab}
          onChange={setTab}
          testID="inbox-tab"
          options={[
            { value: 'received', label: t('inbox.received') },
            { value: 'sent', label: t('inbox.sent') },
            { value: 'history', label: t('inbox.history') },
          ]}
        />
      </FormCard>

      {unread.length > 0 ? (
        <FormCard title={t('inbox.notifications')} testID="inbox-notifications">
          <View style={styles.notificationHeader}>
            <Text style={[styles.unreadCount, { color: colors.textSecondary }]}>
              {`${unread.length} · ${t('inbox.unreadLabel')}`}
            </Text>
            <PrimaryButton label={t('inbox.markAllRead')} onPress={() => { void markAllRead() }} testID="inbox-mark-all-read" />
          </View>
          {unread.slice(0, 5).map(notification => (
            <View key={notification.notification_id} style={styles.notificationRow}>
              <Text style={[styles.notificationText, { color: colors.textPrimary }]}>
                {notificationMessage(notification)}
              </Text>
              <Text style={[styles.notificationDate, { color: colors.textMuted }, ]}>{formatDateTime(notification.created_at)}</Text>
            </View>
          ))}
        </FormCard>
      ) : null}

      {items.length === 0 ? (
        <FormCard testID="inbox-empty">
          <FieldLabel label={t('inbox.empty')} colors={colors} />
        </FormCard>
      ) : (
        items.map(item => (
          <RequestCard
            key={item.relationship_id}
            item={item}
            view={tab === 'history' ? (item.recipient_person_pk === personPk ? 'received' : 'sent') : tab}
            competitionOptions={competitionOptions}
            currentRelationships={currentRelationships.filter(
              current =>
                current.athlete_mapped_pk === item.athlete_mapped_pk &&
                current.relationship_type === item.relationship_type &&
                current.relationship_id !== item.relationship_id,
            )}
            onChanged={() => { void onChanged() }}
          />
        ))
      )}
    </ScrollView>
  )
}

function notificationMessage(notification: RelationshipNotification): string {
  const message = notification.payload?.message
  if (typeof message === 'string' && message) return message
  return notification.kind.replace(/_/g, ' ')
}

interface RequestCardProps {
  item: RelationshipRequest
  view: 'received' | 'sent'
  competitionOptions: { master_id: string; name: string; start_date: string }[]
  currentRelationships: RelationshipRequest[]
  onChanged: () => void
}

function RequestCard({ item, view, competitionOptions, currentRelationships, onChanged }: RequestCardProps) {
  const colors = useThemeColors()
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<'read' | 'write'>('write')
  const [permissions, setPermissions] = useState<string[]>([])
  const [tied, setTied] = useState<string[]>([])
  const [replacementId, setReplacementId] = useState<string | null>(null)

  const pending = item.state === 'pending'
  const coachRequested = item.request_direction === 'coach_to_athlete'
  const showAuthorization = pending && view === 'received' && coachRequested

  const act = useCallback(async (action: 'approve' | 'reject' | 'cancel' | 'revoke') => {
    setWorking(true)
    setError(null)
    try {
      if (action === 'approve' || action === 'reject') {
        await respondRelationshipApi(
          item.relationship_id,
          action,
          action === 'approve' && showAuthorization
            ? {
                scope,
                permissions,
                tied_competition_ids: tied,
                ...(replacementId ? { replace_current_relationship_id: replacementId } : {}),
              }
            : {},
        )
      } else if (action === 'cancel') {
        await cancelRelationshipApi(item.relationship_id)
      } else {
        await revokeRelationshipApi(item.relationship_id)
      }
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('inbox.actionFailed'))
    } finally {
      setWorking(false)
    }
  }, [item.relationship_id, showAuthorization, scope, permissions, tied, replacementId, onChanged])

  const linkedMeetNames = useMemo(
    () =>
      (item.tied_competition_ids ?? []).map(id => {
        const match = competitionOptions.find(competition => competition.master_id === id)
        return match ? `${match.name} (${match.start_date})` : id
      }),
    [item.tied_competition_ids, competitionOptions],
  )

  return (
    <FormCard testID={`inbox-card-${item.relationship_id}`}>
      <View style={styles.cardHeader}>
        <StatusPill label={roleLabel(item.relationship_type)} tone="accent" />
        <StatusPill label={stateLabel(item.state)} tone={stateTone(item.state)} />
      </View>
      <Text style={[styles.cardName, { color: colors.textPrimary }]}>{item.athlete_display_name || t('onboarding.roleAthlete')}</Text>
      <Text style={[styles.cardMeta, { color: colors.textSecondary }]}>
        {coachRequested ? t('inbox.requestedBy') : t('inbox.invitedBy')}
      </Text>
      <Text style={[styles.cardMeta, { color: colors.textMuted }]}>{formatDate(item.created_at)}</Text>
      {item.permissions?.length ? (
        <Text style={[styles.cardMeta, { color: colors.textSecondary }]}>
          {t('inbox.permissions')}: {item.permissions.map(permissionLabel).join(', ')}
        </Text>
      ) : null}
      {item.scope ? (
        <Text style={[styles.cardMeta, { color: colors.textSecondary }]}>
          {t('inbox.scope')}: {item.scope === 'read' ? t('inbox.readOnly') : t('inbox.readWrite')}
        </Text>
      ) : null}
      {linkedMeetNames.length > 0 ? (
        <Text style={[styles.cardMeta, { color: colors.textSecondary }]}>
          {t('inbox.linkedMeets')}: {linkedMeetNames.join(', ')}
        </Text>
      ) : null}
      {item.expires_at ? (
        <Text style={[styles.cardMeta, { color: colors.textMuted }]}>
          {t('inbox.expires')}: {formatDate(item.expires_at)}
        </Text>
      ) : null}
      {item.note ? <Text style={[styles.cardMeta, { color: colors.textPrimary }]}>“{item.note}”</Text> : null}
      <ErrorNote message={error} />

      {showAuthorization ? (
        <View style={styles.authorization}>
          <FieldLabel label={t('inbox.authorizedScope')} colors={colors} />
          <SegmentedPicker<'read' | 'write'>
            value={scope}
            onChange={setScope}
            disabled={working}
            testID={`inbox-scope-${item.relationship_id}`}
            options={[
              { value: 'read', label: t('inbox.readOnly') },
              { value: 'write', label: t('inbox.readWrite') },
            ]}
          />
          <View style={styles.authorizationBlock}>
            <FieldLabel label={t('inbox.authorizedPermissions')} colors={colors} />
            <View style={styles.chipWrap}>
              {PERMISSION_DOMAINS.map(([domain]) => (
                <Fragment key={domain}>
                  <Pressable
                    key={`${domain}-read`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: permissions.includes(`${domain}:read`), disabled: working }}
                    testID={`inbox-permission-${item.relationship_id}-${domain}-read`}
                    onPress={() => {
                      setPermissions(current =>
                        current.includes(`${domain}:read`)
                          ? current.filter(value => value !== `${domain}:read`)
                          : [...current, `${domain}:read`],
                      )
                    }}
                    disabled={working}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: permissions.includes(`${domain}:read`) ? colors.accent : colors.bgElevated,
                        borderColor: permissions.includes(`${domain}:read`) ? colors.accent : colors.borderSubtle,
                        opacity: working ? 0.5 : pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: permissions.includes(`${domain}:read`) ? colors.onAccent : colors.textSecondary }]}>
                      {permissionLabel(`${domain}:read`)}
                    </Text>
                  </Pressable>
                  <Pressable
                    key={`${domain}-write`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: permissions.includes(`${domain}:write`), disabled: working }}
                    testID={`inbox-permission-${item.relationship_id}-${domain}-write`}
                    onPress={() => {
                      setPermissions(current =>
                        current.includes(`${domain}:write`)
                          ? current.filter(value => value !== `${domain}:write`)
                          : [...current, `${domain}:write`],
                      )
                    }}
                    disabled={working}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: permissions.includes(`${domain}:write`) ? colors.accent : colors.bgElevated,
                        borderColor: permissions.includes(`${domain}:write`) ? colors.accent : colors.borderSubtle,
                        opacity: working ? 0.5 : pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: permissions.includes(`${domain}:write`) ? colors.onAccent : colors.textSecondary }]}>
                      {permissionLabel(`${domain}:write`)}
                    </Text>
                  </Pressable>
                </Fragment>
              ))}
            </View>
          </View>
          {competitionOptions.length > 0 ? (
            <View style={styles.authorizationBlock}>
              <FieldLabel label={t('inbox.linkedMeets')} colors={colors} />
              <View style={styles.chipWrap}>
                {competitionOptions.map(competition => {
                  const active = tied.includes(competition.master_id)
                  return (
                    <Pressable
                      key={competition.master_id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: working }}
                      testID={`inbox-meet-${item.relationship_id}-${competition.master_id}`}
                      onPress={() => {
                        setTied(current =>
                          current.includes(competition.master_id)
                            ? current.filter(value => value !== competition.master_id)
                            : [...current, competition.master_id],
                        )
                      }}
                      disabled={working}
                      style={({ pressed }) => [
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accent : colors.bgElevated,
                          borderColor: active ? colors.accent : colors.borderSubtle,
                          opacity: working ? 0.5 : pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.chipText, { color: active ? colors.onAccent : colors.textSecondary }]}>
                        {competition.name} ({competition.start_date})
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ) : null}
          {currentRelationships.length > 0 ? (
            <View style={styles.authorizationBlock}>
              <FieldLabel label={t('inbox.replaceCurrent')} colors={colors} />
              <View style={styles.chipWrap}>
                {currentRelationships.map(current => {
                  const active = replacementId === current.relationship_id
                  return (
                    <Pressable
                      key={current.relationship_id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: working }}
                      testID={`inbox-replace-${item.relationship_id}-${current.relationship_id}`}
                      onPress={() => {
                        setReplacementId(active ? null : current.relationship_id)
                      }}
                      disabled={working}
                      style={({ pressed }) => [
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accent : colors.bgElevated,
                          borderColor: active ? colors.accent : colors.borderSubtle,
                          opacity: working ? 0.5 : pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.chipText, { color: active ? colors.onAccent : colors.textSecondary }]}>
                        {roleLabel(current.relationship_type)} · {formatDate(current.expires_at)}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.actions}>
        {pending && view === 'received' ? (
          <>
            <PrimaryButton label={t('inbox.approve')} onPress={() => { void act('approve') }} busy={working} testID={`inbox-approve-${item.relationship_id}`} />
            <PrimaryButton label={t('inbox.reject')} tone="danger" onPress={() => { void act('reject') }} busy={working} testID={`inbox-reject-${item.relationship_id}`} />
          </>
        ) : null}
        {pending && view === 'sent' ? (
          <PrimaryButton label={t('inbox.cancelRequest')} tone="danger" onPress={() => { void act('cancel') }} busy={working} testID={`inbox-cancel-${item.relationship_id}`} />
        ) : null}
        {item.state === 'approved' && view === 'received' ? (
          <PrimaryButton label={t('inbox.revoke')} tone="danger" onPress={() => { void act('revoke') }} busy={working} testID={`inbox-revoke-${item.relationship_id}`} />
        ) : null}
      </View>
    </FormCard>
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
  cardHeader: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  cardName: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  cardMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  authorization: {
    gap: 10,
  },
  authorizationBlock: {
    gap: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  notificationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  unreadCount: {
    fontSize: 13,
    fontWeight: '600',
  },
  notificationRow: {
    gap: 2,
  },
  notificationText: {
    fontSize: 14,
    lineHeight: 19,
  },
  notificationDate: {
    fontSize: 12,
  },
})
