import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import { OnboardingEditView } from '@/domains/settings/onboarding-edit-view'
import type { Role } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useSession } from '@/domains/auth'
import { useEntry } from '@/domains/entry'
import {
  hydrateDevicePrefs,
  DEFAULT_BAR_WEIGHT_KG,
  setBarWeightKg,
  setCalculationSex,
  setDefaultSessionsView,
  setLanguagePreference,
  setPlateInventory,
  setTheme,
  setUnit,
  useDevicePrefs,
  type SessionsViewPreference,
  type ThemePreference,
  type WeightUnit,
} from '@/domains/settings/device-prefs'
import {
  getPublicationSettings,
  getSettings,
  listGrantsApi,
  updatePublicationSettings,
  updateRankingLocation,
  type Grant,
  type PublicationSettings,
  type UserSettings,
} from '@/domains/settings/api'
import {
  ErrorNote,
  FieldLabel,
  FormCard,
  LoadingRow,
  PrimaryButton,
  SegmentedPicker,
  StatusPill,
  TextInputField,
} from '@/domains/settings/form-controls'

const PUBLICATION_DOMAINS: [string, string][] = [
  ['program', 'settings.publication.program'],
  ['sessions', 'settings.publication.sessions'],
  ['competition', 'settings.publication.competition'],
  ['performance', 'settings.publication.performance'],
  ['weight-log', 'settings.publication.weightLog'],
  ['lift-profiles', 'settings.publication.liftProfiles'],
  ['analytics', 'settings.publication.analytics'],
  ['videos', 'settings.publication.videos'],
  ['goals', 'settings.publication.goals'],
  ['glossary', 'settings.publication.glossary'],
  ['templates', 'settings.publication.templates'],
  ['federation', 'settings.publication.federation'],
  ['imports', 'settings.publication.imports'],
]

type SettingsSection = 'profile' | 'preferences' | 'grants' | 'account'

function roleLabel(role: Role): string {
  if (role === 'athlete') return t('onboarding.roleAthlete')
  if (role === 'coach') return t('onboarding.roleCoach')
  return t('onboarding.roleHandler')
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString()
}

function isActiveGrant(grant: Grant): boolean {
  if (grant.revoked_at) return false
  if (!grant.expires_at) return false
  return new Date(grant.expires_at).getTime() > Date.now()
}

export interface SettingsViewProps {
  testID?: string
}

export function SettingsView({ testID = 'settings-view' }: SettingsViewProps) {
  const colors = useThemeColors()
  const [section, setSection] = useState<SettingsSection>('profile')
  const sections: { value: SettingsSection; label: string }[] = [
    { value: 'profile', label: t('settings.tabs.profile') },
    { value: 'preferences', label: t('settings.tabs.preferences') },
    { value: 'grants', label: t('settings.tabs.roster') },
    { value: 'account', label: t('settings.tabs.account') },
  ]
  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View style={styles.sectionTabs}>
        <SegmentedPicker<SettingsSection>
          value={section}
          onChange={setSection}
          testID="settings-section"
          options={sections.map(item => ({ value: item.value, label: item.label }))}
        />
      </View>
      {section === 'profile' ? <ProfilePrivacySection /> : null}
      {section === 'preferences' ? <PreferencesSection /> : null}
      {section === 'grants' ? <GrantsSection /> : null}
      {section === 'account' ? <AccountSection /> : null}
    </View>
  )
}

function ProfilePrivacySection() {
  const colors = useThemeColors()
  const { readOnly, access } = useEntry()
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [publication, setPublication] = useState<PublicationSettings | null>(null)
  const [selectedDomains, setSelectedDomains] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextSettings, nextPublication] = await Promise.all([
        getSettings(),
        getPublicationSettings().catch(() => null),
      ])
      setSettings(nextSettings)
      setPublication(nextPublication)
      setSelectedDomains(nextPublication?.domains ?? [])
    } catch {
      setError(t('settings.loadFailed'))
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

  const publicationDirty = useMemo(() => {
    if (!publication) return false
    const current = [...publication.domains].sort().join(',')
    const selected = [...selectedDomains].sort().join(',')
    return current !== selected
  }, [publication, selectedDomains])

  const locked = readOnly || !settings || !access?.is_self

  const savePublication = useCallback(async () => {
    if (!publication || saving || locked) return
    setSaving(true)
    setError(null)
    try {
      const next = await updatePublicationSettings(selectedDomains)
      setPublication(next)
      setSelectedDomains(next.domains)
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('settings.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [publication, saving, locked, selectedDomains])

  const isAthlete = (settings?.roles ?? []).includes('athlete')

  if (loading) {
    return <LoadingRow />
  }

  return (
    <ScrollView style={[styles.sectionScreen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.sectionContent} contentInsetAdjustmentBehavior="automatic">
      <ErrorNote message={error} />
      {locked ? (
        <FormCard testID="settings-profile-readonly">
          <StatusPill label={t('settings.readOnlyAccess')} tone="muted" />
          <FieldLabel label={t('settings.readOnlyHint')} colors={colors} />
        </FormCard>
      ) : null}

      <FormCard title={t('settings.profileAndPrivacy')} testID="settings-privacy">
        {settings ? (
          <>
            <MetricLine label={t('ownProfile.nickname')} value={`@${settings.nickname}`} />
            <MetricLine label={t('publicProfile.displayName')} value={settings.display_name} />
            <MetricLine
              label={t('ownProfile.visibility')}
              value={settings.profile_visibility === 'public' ? t('settings.public') : t('settings.private')}
            />
            <Pressable
              accessibilityRole="button"
              testID="settings-open-profile"
              onPress={() => { router.push('/profile') }}
              style={({ pressed }) => [styles.linkButton, { borderColor: colors.accent, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={[styles.linkText, { color: colors.accent }]}>{t('settings.editProfile')}</Text>
            </Pressable>
          </>
        ) : null}
      </FormCard>

      {settings && settings.tags.length > 0 ? (
        <FormCard title={t('ownProfile.tags')} testID="settings-tags">
          <View style={styles.chipWrap}>
            {settings.tags.map(tag => (
              <StatusPill
                key={tag.tag}
                label={tag.approved ? tag.tag : `${tag.tag} · ${t('settings.tagPending')}`}
                tone={tag.approved ? 'success' : 'warning'}
                testID={`settings-tag-${tag.tag}`}
              />
            ))}
          </View>
          <FieldLabel label={t('settings.tagApprovalHint')} colors={colors} />
        </FormCard>
      ) : null}

      {isAthlete ? (
        <FormCard title={t('settings.publicationTitle')} testID="settings-publication">
          <FieldLabel label={t('settings.publicationHint')} colors={colors} />
          <View style={styles.chipWrap}>
            {PUBLICATION_DOMAINS.map(([domain, key]) => {
              const active = selectedDomains.includes(domain)
              return (
                <Pressable
                  key={domain}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: locked || saving }}
                  testID={`settings-publication-${domain}`}
                  onPress={() => {
                    setSelectedDomains(current =>
                      current.includes(domain) ? current.filter(value => value !== domain) : [...current, domain],
                    )
                  }}
                  disabled={locked || saving}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accent : colors.bgElevated,
                      borderColor: active ? colors.accent : colors.borderSubtle,
                      opacity: locked || saving ? 0.5 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? colors.onAccent : colors.textSecondary }]}>{t(key as Parameters<typeof t>[0])}</Text>
                </Pressable>
              )
            })}
          </View>
          {!publication ? <FieldLabel label={t('settings.publicationUnavailable')} colors={colors} /> : null}
          {publicationDirty && !locked ? (
            <PrimaryButton label={t('settings.savePublication')} onPress={() => { void savePublication() }} busy={saving} testID="settings-save-publication" />
          ) : null}
        </FormCard>
      ) : null}
    </ScrollView>
  )
}

function PreferencesSection() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const prefs = useDevicePrefs()

  useEffect(() => {
    let active = true
    ;(async () => {
      if (!active) return
      await hydrateDevicePrefs()
    })()
    return () => { active = false }
  }, [])
  const [serverSettings, setServerSettings] = useState<UserSettings | null>(null)
  const [country, setCountry] = useState('')
  const [region, setRegion] = useState('')
  const [savingLocation, setSavingLocation] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const settings = await getSettings()
      setServerSettings(settings)
      setCountry(settings.ranking_country ?? '')
      setRegion(settings.ranking_region ?? '')
    } catch {
      setError(t('settings.loadFailed'))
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

  const locationDirty = useMemo(() => {
    if (!serverSettings) return false
    return (serverSettings.ranking_country ?? '') !== country || (serverSettings.ranking_region ?? '') !== region
  }, [serverSettings, country, region])

  const saveLocation = useCallback(async () => {
    setSavingLocation(true)
    setError(null)
    try {
      await updateRankingLocation({
        ranking_country: country.trim() || null,
        ranking_region: region.trim() || null,
      })
      await load()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('settings.saveFailed'))
    } finally {
      setSavingLocation(false)
    }
  }, [country, region, load])

  return (
    <ScrollView style={[styles.sectionScreen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.sectionContent} contentInsetAdjustmentBehavior="automatic">
      <ErrorNote message={error} />

      <FormCard title={t('settings.appearance')} testID="settings-appearance">
        <FieldLabel label={t('settings.theme')} colors={colors} />
        <SegmentedPicker<ThemePreference>
          value={prefs.theme}
          onChange={setTheme}
          testID="settings-theme"
          options={[
            { value: 'system', label: t('settings.themeSystem') },
            { value: 'light', label: t('settings.themeLight') },
            { value: 'dark', label: t('settings.themeDark') },
          ]}
        />
        <FieldLabel label={t('settings.language')} colors={colors} />
        <SegmentedPicker<'system' | 'en' | 'fr'>
          value={prefs.language}
          onChange={setLanguagePreference}
          testID="settings-language"
          options={[
            { value: 'system', label: t('settings.languageSystem') },
            { value: 'en', label: 'English' },
            { value: 'fr', label: 'Français' },
          ]}
        />
        <FieldLabel label={t('settings.languageHint')} colors={colors} />
      </FormCard>

      <FormCard title={t('settings.trainingPreferences')} testID="settings-training">
        <FieldLabel label={t('settings.unit')} colors={colors} />
        <SegmentedPicker<WeightUnit>
          value={prefs.unit}
          onChange={setUnit}
          testID="settings-unit"
          options={[
            { value: 'kg', label: 'kg' },
            { value: 'lb', label: 'lb' },
          ]}
        />
        <TextInputField
          label={`${t('settings.barWeight')} (${prefs.unit})`}
          value={String(prefs.barWeightKg)}
          onChangeText={text => {
            const value = Number(text)
            if (Number.isFinite(value) && value > 0) setBarWeightKg(value)
          }}
          keyboardType="decimal-pad"
          editable={!readOnly}
          testID="settings-bar-weight"
        />
        <Pressable
          accessibilityRole="button"
          testID="settings-bar-weight-reset"
          onPress={() => { setBarWeightKg(prefs.unit === 'lb' ? 20.41165 : DEFAULT_BAR_WEIGHT_KG) }}
          disabled={readOnly}
          style={({ pressed }) => [styles.linkButton, { borderColor: colors.borderSubtle, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={[styles.linkText, { color: colors.textSecondary }]}>{t('settings.resetBarWeight')}</Text>
        </Pressable>
        <FieldLabel label={`${t('settings.plateInventory')} (${prefs.unit})`} colors={colors} />
        <PlateInventoryEditor unit={prefs.unit} plates={prefs.unit === 'kg' ? prefs.plateInventoryKg : prefs.plateInventoryLb} disabled={readOnly} />
        <FieldLabel label={t('settings.sexInCalculations')} colors={colors} />
        <SegmentedPicker<'male' | 'female'>
          value={prefs.calculationSex}
          onChange={setCalculationSex}
          testID="settings-calculation-sex"
          options={[
            { value: 'male', label: t('settings.sexMale') },
            { value: 'female', label: t('settings.sexFemale') },
          ]}
        />
        <FieldLabel label={t('settings.defaultSessionsView')} colors={colors} />
        <SegmentedPicker<SessionsViewPreference>
          value={prefs.defaultSessionsView}
          onChange={setDefaultSessionsView}
          testID="settings-sessions-view"
          options={[
            { value: 'agenda', label: t('settings.viewAgenda') },
            { value: 'month', label: t('settings.viewMonth') },
            { value: 'compact', label: t('settings.viewCompact') },
          ]}
        />
        <StatusPill label={t('settings.devicePrefsHint')} tone="muted" />
      </FormCard>

      <FormCard title={t('settings.rankingsLocation')} testID="settings-ranking">
        <FieldLabel label={t('settings.rankingHint')} colors={colors} />
        <TextInputField
          label={t('settings.rankingCountry')}
          value={country}
          onChangeText={setCountry}
          editable={!readOnly}
          testID="settings-ranking-country"
        />
        <TextInputField
          label={t('settings.rankingRegion')}
          value={region}
          onChangeText={setRegion}
          editable={!readOnly}
          testID="settings-ranking-region"
        />
        {!readOnly ? (
          <PrimaryButton
            label={locationDirty ? t('common.save') : t('common.noChanges')}
            onPress={() => { void saveLocation() }}
            disabled={!locationDirty || savingLocation}
            busy={savingLocation}
            testID="settings-save-ranking"
          />
        ) : (
          <StatusPill label={t('settings.readOnlyAccess')} tone="muted" />
        )}
      </FormCard>
    </ScrollView>
  )
}

interface PlateInventoryEditorProps {
  unit: WeightUnit
  plates: number[]
  disabled: boolean
}

function PlateInventoryEditor({ unit, plates, disabled }: PlateInventoryEditorProps) {
  const colors = useThemeColors()
  const [text, setText] = useState('')
  const addPlate = useCallback(() => {
    const value = Number(text.replace(',', '.'))
    if (!Number.isFinite(value) || value <= 0) return
    setPlateInventory(unit, [...plates, value])
    setText('')
  }, [text, plates, unit])
  return (
    <View style={styles.inventory}>
      <View style={styles.inventoryRow}>
        <View style={styles.inventoryInput}>
          <TextInputField
            label={t('settings.addPlate')}
            value={text}
            onChangeText={setText}
            keyboardType="decimal-pad"
            editable={!disabled}
            testID="settings-plate-input"
          />
        </View>
        <PrimaryButton label={t('settings.addPlateAction')} onPress={addPlate} disabled={disabled || !text.trim()} testID="settings-add-plate" />
      </View>
      <View style={styles.chipWrap}>
        {plates.map((plate, index) => (
          <Pressable
            key={`${plate}-${index}`}
            accessibilityRole="button"
            testID={`settings-plate-${unit}-${plate}-${index}`}
            onPress={() => { setPlateInventory(unit, plates.filter((_, position) => position !== index)) }}
            disabled={disabled}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={[styles.chipText, { color: colors.textSecondary }, tabularNums]}>{`${plate} ${unit}`}</Text>
          </Pressable>
        ))}
      </View>
      {plates.length === 0 ? <FieldLabel label={t('settings.platesEmpty')} colors={colors} /> : null}
    </View>
  )
}

function GrantsSection() {
  const colors = useThemeColors()
  const { access, readOnly } = useEntry()
  const [grants, setGrants] = useState<Grant[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const isAthleteOwner = access?.is_self === true && !readOnly

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await listGrantsApi({ include_inactive: true })
      setGrants([...result.active, ...result.inactive])
    } catch {
      setError(t('settings.grantsLoadFailed'))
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

  const sorted = useMemo(() => [...grants].sort((a, b) => b.created_at.localeCompare(a.created_at)), [grants])

  return (
    <ScrollView style={[styles.sectionScreen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.sectionContent} contentInsetAdjustmentBehavior="automatic">
      <ErrorNote message={error} />
      <FormCard title={t('settings.grantsTitle')} testID="settings-grants">
        <FieldLabel label={t('settings.grantsHint')} colors={colors} />
        {loading ? <LoadingRow /> : null}
        {!loading && sorted.length === 0 ? <FieldLabel label={t('settings.grantsEmpty')} colors={colors} /> : null}
        {sorted.map(grant => {
          const active = isActiveGrant(grant)
          return (
            <View key={grant.sk} style={[styles.grantCard, { borderColor: colors.borderSubtle }]} testID={`settings-grant-${grant.sk}`}>
              <View style={styles.cardHeader}>
                <StatusPill label={roleGrantLabel(grant.grant_type)} tone="accent" />
                <StatusPill label={grant.scope === 'write' ? t('settings.scopeWrite') : t('settings.scopeRead')} tone="muted" />
                <StatusPill label={active ? t('settings.grantActive') : t('settings.grantInactive')} tone={active ? 'success' : 'danger'} />
              </View>
              <Text style={[styles.grantName, { color: colors.textPrimary }]}>{grant.grantee_nickname || t('settings.sharedUser')}</Text>
              <Text style={[styles.grantMeta, { color: colors.textMuted }, tabularNums]}>
                {t('settings.grantExpires')}: {formatDate(grant.expires_at)}
                {grant.revoked_at ? ` · ${t('settings.grantRevoked')}: ${formatDate(grant.revoked_at)}` : ''}
              </Text>
              {grant.tied_competition_ids.length > 0 ? (
                <Text style={[styles.grantMeta, { color: colors.textSecondary }]}>
                  {t('settings.grantMeets')}: {grant.tied_competition_ids.join(', ')}
                </Text>
              ) : null}
              {grant.note ? <Text style={[styles.grantMeta, { color: colors.textSecondary }]}>“{grant.note}”</Text> : null}
            </View>
          )
        })}
      </FormCard>
      {!isAthleteOwner ? (
        <FormCard testID="settings-grants-readonly">
          <StatusPill label={t('settings.readOnlyAccess')} tone="muted" />
          <FieldLabel label={t('settings.grantsManageHint')} colors={colors} />
        </FormCard>
      ) : null}
      <FormCard title={t('settings.shareAccess')} testID="settings-share">
        <FieldLabel label={t('settings.shareHint')} colors={colors} />
        <Pressable
          accessibilityRole="button"
          testID="settings-open-inbox"
          onPress={() => { router.push('/inbox') }}
          style={({ pressed }) => [styles.linkButton, { borderColor: colors.accent, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={[styles.linkText, { color: colors.accent }]}>{t('settings.openInbox')}</Text>
        </Pressable>
      </FormCard>
    </ScrollView>
  )
}

function roleGrantLabel(type: Grant['grant_type']): string {
  if (type === 'coach') return t('roster.type.coach')
  if (type === 'handler') return t('roster.type.handler')
  return t('roster.type.peer')
}

function AccountSection() {
  const colors = useThemeColors()
  const { signOut } = useSession()
  const { roles, activeRole, changeRole, refresh } = useEntry()
  const [switching, setSwitching] = useState<Role | null>(null)
  const [error, setError] = useState<string | null>(null)

  const switchRole = useCallback(async (role: Role) => {
    setSwitching(role)
    setError(null)
    try {
      await changeRole(role)
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('settings.roleChangeFailed'))
    } finally {
      setSwitching(null)
    }
  }, [changeRole])

  return (
    <ScrollView style={[styles.sectionScreen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.sectionContent} contentInsetAdjustmentBehavior="automatic">
      <ErrorNote message={error} />

      <FormCard title={t('settings.onboardingEntry')} testID="settings-onboarding">
        <FieldLabel label={t('settings.onboardingHint')} colors={colors} />
        <Pressable
          accessibilityRole="button"
          testID="settings-edit-onboarding"
          onPress={() => { router.push('/onboarding') }}
          style={({ pressed }) => [styles.linkButton, { borderColor: colors.borderSubtle, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={[styles.linkText, { color: colors.textSecondary }]}>{t('accessGate.editOnboarding')}</Text>
        </Pressable>
      </FormCard>

      <OnboardingEditView testID="settings-onboarding-edit" />

      {roles.length > 1 ? (
        <FormCard title={t('settings.roleChange')} testID="settings-role">
          <View style={styles.chipWrap}>
            {roles.map(role => {
              const active = role === activeRole
              return (
                <Pressable
                  key={role}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: switching !== null }}
                  testID={`settings-role-${role}`}
                  onPress={() => { void switchRole(role) }}
                  disabled={active || switching !== null}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accent : colors.bgElevated,
                      borderColor: active ? colors.accent : colors.borderSubtle,
                      opacity: switching !== null && !active ? 0.6 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? colors.onAccent : colors.textSecondary }]}>{roleLabel(role)}</Text>
                </Pressable>
              )
            })}
          </View>
          <Pressable
            accessibilityRole="button"
            testID="settings-refresh-entry"
            onPress={() => { void refresh() }}
            style={({ pressed }) => [styles.linkButton, { borderColor: colors.borderSubtle, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.linkText, { color: colors.textSecondary }]}>{t('common.reloadProgram')}</Text>
          </Pressable>
        </FormCard>
      ) : null}

      <FormCard title={t('settings.account')} testID="settings-account">
        <PrimaryButton label={t('settings.logout')} tone="danger" onPress={() => { void signOut() }} testID="settings-logout" />
      </FormCard>
    </ScrollView>
  )
}

function MetricLine({ label, value }: { label: string; value: string }) {
  const colors = useThemeColors()
  return (
    <View style={styles.metricRow}>
      <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: colors.textPrimary }]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  sectionTabs: {
    padding: 16,
    paddingBottom: 8,
  },
  sectionScreen: {
    flex: 1,
  },
  sectionContent: {
    padding: 16,
    paddingTop: 8,
    gap: 12,
    paddingBottom: 40,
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
  cardHeader: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  grantCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 6,
  },
  grantName: {
    fontSize: 15,
    fontWeight: '700',
  },
  grantMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  metricLabel: {
    fontSize: 14,
    flexShrink: 1,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  inventory: {
    gap: 10,
  },
  inventoryRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  inventoryInput: {
    flex: 1,
  },
})
