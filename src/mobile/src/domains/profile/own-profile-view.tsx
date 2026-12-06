import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { AGE_CATEGORY_OPTIONS, type AgeCategory, type MasterFederation } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import {
  addTag,
  ErrorNote,
  fetchFederations,
  fetchTagCatalog,
  FieldLabel,
  FormCard,
  getSettings,
  LoadingRow,
  PrimaryButton,
  removeTag,
  SegmentedPicker,
  StatusPill,
  submitOnboardingProfile,
  TextInputField,
  ToggleRow,
  updateAgeClass,
  updateNickname,
  updateProfile,
  type ProfileTag,
  type ProfileVisibility,
  type TagCatalogEntry,
  type UserSettings,
} from '@/domains/settings'

const NICKNAME_PATTERN = /^[a-z0-9_-]{2,32}$/

export interface OwnProfileViewProps {
  testID?: string
}

export function OwnProfileView({ testID = 'own-profile-view' }: OwnProfileViewProps) {
  const colors = useThemeColors()
  const { readOnly, refresh } = useEntry()
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [federations, setFederations] = useState<MasterFederation[]>([])
  const [tagCatalog, setTagCatalog] = useState<TagCatalogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [nickname, setNickname] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [bio, setBio] = useState('')
  const [visibility, setVisibility] = useState<ProfileVisibility>('private')
  const [publicSummary, setPublicSummary] = useState(false)
  const [ageClass, setAgeClass] = useState<AgeCategory>('open')
  const [selectedFederations, setSelectedFederations] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextSettings, federationList, catalog] = await Promise.all([
        getSettings(),
        fetchFederations().catch(() => [] as MasterFederation[]),
        fetchTagCatalog().catch(() => [] as TagCatalogEntry[]),
      ])
      setSettings(nextSettings)
      setFederations(federationList)
      setTagCatalog(catalog)
      setNickname(nextSettings.nickname)
      setDisplayName(nextSettings.display_name)
      setBio(nextSettings.bio)
      setVisibility(nextSettings.profile_visibility)
      setPublicSummary(nextSettings.public_training_summary_enabled)
      setAgeClass(nextSettings.age_class ?? 'open')
      setSelectedFederations(nextSettings.federations ?? [])
    } catch {
      setError(t('ownProfile.loadFailed'))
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

  const applySettings = useCallback((next: UserSettings) => {
    setSettings(next)
    setNickname(next.nickname)
    setDisplayName(next.display_name)
    setBio(next.bio)
    setVisibility(next.profile_visibility)
    setPublicSummary(next.public_training_summary_enabled)
    setAgeClass(next.age_class ?? 'open')
    setSelectedFederations(next.federations ?? [])
  }, [])

  const approvedTagNames = useMemo(
    () => new Set(tagCatalog.filter(entry => entry.status === 'approved').map(entry => entry.tag)),
    [tagCatalog],
  )

  const shownTags = useMemo(
    () => (settings?.tags ?? []).filter((tag: ProfileTag) => approvedTagNames.has(tag.tag)),
    [settings, approvedTagNames],
  )

  const activeFederationOptions = useMemo(
    () => federations.filter(federation => federation.status === 'active'),
    [federations],
  )

  const nicknameError = useMemo(() => {
    const trimmed = nickname.trim()
    if (trimmed === (settings?.nickname ?? '')) return null
    if (!NICKNAME_PATTERN.test(trimmed)) return t('ownProfile.nicknameInvalid')
    return null
  }, [nickname, settings])

  const displayNameError = useMemo(() => {
    if (!displayName.trim()) return t('ownProfile.displayNameRequired')
    return null
  }, [displayName])

  const federationsChanged = useMemo(
    () => JSON.stringify(selectedFederations) !== JSON.stringify(settings?.federations ?? []),
    [selectedFederations, settings],
  )

  const dirty = useMemo(() => {
    if (!settings) return false
    return (
      nickname.trim() !== settings.nickname ||
      displayName.trim() !== settings.display_name ||
      bio.trim() !== settings.bio ||
      visibility !== settings.profile_visibility ||
      publicSummary !== settings.public_training_summary_enabled ||
      ageClass !== settings.age_class ||
      federationsChanged
    )
  }, [settings, nickname, displayName, bio, visibility, publicSummary, ageClass, federationsChanged])

  const locked = readOnly || !settings

  const save = useCallback(async () => {
    if (!settings || saving || locked) return
    if (nicknameError || displayNameError) {
      setError(nicknameError ?? displayNameError)
      return
    }
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      let next = settings
      if (nickname.trim() && nickname.trim() !== settings.nickname) next = await updateNickname(nickname.trim())
      if (federationsChanged) {
        next = await submitOnboardingProfile({
          display_name: displayName.trim(),
          bio: bio.trim(),
          profile_visibility: visibility,
          federations: selectedFederations,
        })
      } else {
        next = await updateProfile({
          profile_visibility: visibility,
          display_name: displayName.trim(),
          bio: bio.trim(),
          public_training_summary_enabled: publicSummary,
        })
      }
      if (ageClass !== settings.age_class) next = await updateAgeClass(ageClass)
      applySettings(next)
      setNotice(t('ownProfile.saved'))
      void refresh()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('ownProfile.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [settings, saving, locked, nicknameError, displayNameError, nickname, federationsChanged, displayName, bio, visibility, selectedFederations, publicSummary, ageClass, applySettings, refresh])

  const toggleFederation = useCallback((value: string) => {
    setSelectedFederations(current =>
      current.includes(value) ? current.filter(item => item !== value) : [...current, value],
    )
  }, [])

  const handleAddTag = useCallback(async () => {
    const tag = tagInput.trim()
    if (!tag || saving) return
    setSaving(true)
    setError(null)
    try {
      const next = await addTag(tag)
      setSettings(next)
      setTagInput('')
      setNotice(t('ownProfile.saved'))
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('ownProfile.tagFailed'))
    } finally {
      setSaving(false)
    }
  }, [tagInput, saving])

  const handleRemoveTag = useCallback(async (tag: string) => {
    setSaving(true)
    setError(null)
    try {
      const next = await removeTag(tag)
      setSettings(next)
      setNotice(t('ownProfile.saved'))
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('ownProfile.tagFailed'))
    } finally {
      setSaving(false)
    }
  }, [])

  if (loading) {
    return (
      <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <LoadingRow />
      </View>
    )
  }

  if (!settings) {
    return (
      <View testID={testID} style={[styles.screen, styles.content, { backgroundColor: colors.bgBase }]}>
        <ErrorNote message={error ?? t('ownProfile.loadFailed')} />
        <PrimaryButton label={t('common.retry')} onPress={() => { void load() }} testID="own-profile-retry" />
      </View>
    )
  }

  return (
    <ScrollView testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      {readOnly ? (
        <FormCard testID="own-profile-readonly">
          <StatusPill label={t('settings.readOnlyAccess')} tone="muted" />
          <FieldLabel label={t('ownProfile.readOnlyHint')} colors={colors} />
        </FormCard>
      ) : null}
      <ErrorNote message={error} />
      {notice && !error ? <StatusPill label={notice} tone="success" testID="own-profile-saved" /> : null}
      {dirty && !locked ? <StatusPill label={t('common.unsavedChanges')} tone="warning" testID="own-profile-unsaved" /> : null}

      <FormCard title={t('ownProfile.identity')} testID="own-profile-identity">
        <TextInputField
          label={t('ownProfile.nickname')}
          value={nickname}
          onChangeText={setNickname}
          autoCapitalize="none"
          maxLength={32}
          editable={!locked}
          testID="own-profile-nickname"
        />
        {nicknameError ? <FieldLabel label={nicknameError} colors={colors} /> : null}
        <TextInputField
          label={t('ownProfile.displayName')}
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={80}
          editable={!locked}
          testID="own-profile-display-name"
        />
        {displayNameError ? <FieldLabel label={displayNameError} colors={colors} /> : null}
        <TextInputField
          label={t('ownProfile.bio')}
          value={bio}
          onChangeText={setBio}
          multiline
          maxLength={280}
          editable={!locked}
          testID="own-profile-bio"
        />
      </FormCard>

      <FormCard title={t('ownProfile.visibility')} testID="own-profile-visibility">
        <SegmentedPicker<ProfileVisibility>
          value={visibility}
          onChange={setVisibility}
          disabled={locked}
          testID="own-profile-visibility"
          options={[
            { value: 'private', label: t('settings.private') },
            { value: 'public', label: t('settings.public') },
          ]}
        />
        <ToggleRow
          label={t('ownProfile.publicSummary')}
          value={publicSummary}
          onValueChange={setPublicSummary}
          disabled={locked}
          testID="own-profile-public-summary"
        />
      </FormCard>

      <FormCard title={t('ownProfile.federations')} testID="own-profile-federations">
        <View style={styles.chipWrap}>
          {activeFederationOptions.map(federation => {
            const value = federation.abbreviation || federation.name
            return (
              <Chip
                key={value}
                label={federation.abbreviation ? `${federation.name} (${federation.abbreviation})` : federation.name}
                active={selectedFederations.includes(value)}
                disabled={locked}
                onPress={() => { toggleFederation(value) }}
                testID={`own-profile-federation-${value}`}
              />
            )
          })}
        </View>
        {activeFederationOptions.length === 0 ? <FieldLabel label={t('profiles.federationUnset')} colors={colors} /> : null}
        <FieldLabel label={t('ownProfile.federationHint')} colors={colors} />
      </FormCard>

      <FormCard title={t('ownProfile.ageClass')} testID="own-profile-age-class">
        <View style={styles.chipWrap}>
          {AGE_CATEGORY_OPTIONS.map(option => (
            <Chip
              key={option.value}
              label={option.label}
              active={ageClass === option.value}
              disabled={locked}
              onPress={() => { setAgeClass(option.value) }}
              testID={`own-profile-age-${option.value}`}
            />
          ))}
        </View>
      </FormCard>

      <FormCard title={t('ownProfile.tags')} testID="own-profile-tags">
        <View style={styles.chipWrap}>
          {shownTags.map(tag => (
            <Chip
              key={tag.tag}
              label={tag.tag}
              active
              disabled={locked}
              onPress={() => { void handleRemoveTag(tag.tag) }}
              testID={`own-profile-tag-${tag.tag}`}
            />
          ))}
        </View>
        {shownTags.length === 0 ? <FieldLabel label={t('ownProfile.tagsEmpty')} colors={colors} /> : null}
        <View style={styles.tagRow}>
          <View style={styles.tagInput}>
            <TextInputField
              label={t('ownProfile.tagName')}
              value={tagInput}
              onChangeText={setTagInput}
              editable={!locked}
              maxLength={32}
              autoCapitalize="none"
              testID="own-profile-tag-input"
            />
          </View>
          <PrimaryButton
            label={t('ownProfile.addTag')}
            onPress={() => { void handleAddTag() }}
            disabled={locked || !tagInput.trim()}
            busy={saving}
            testID="own-profile-add-tag"
          />
        </View>
      </FormCard>

      {!readOnly ? (
        <View style={styles.saveArea}>
          <PrimaryButton
            label={dirty ? t('common.save') : t('common.noChanges')}
            onPress={() => { void save() }}
            disabled={!dirty || saving}
            busy={saving}
            testID="own-profile-save"
          />
        </View>
      ) : null}
    </ScrollView>
  )
}

interface ChipProps {
  label: string
  active: boolean
  disabled: boolean
  onPress: () => void
  testID: string
}

function Chip({ label, active, disabled, onPress, testID }: ChipProps) {
  const colors = useThemeColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? colors.accent : colors.bgElevated,
          borderColor: active ? colors.accent : colors.borderSubtle,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      <Text style={[styles.chipText, { color: active ? colors.onAccent : colors.textSecondary }]}>{label}</Text>
    </Pressable>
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
  tagRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  tagInput: {
    flex: 1,
  },
  saveArea: {
    paddingTop: 4,
  },
})
