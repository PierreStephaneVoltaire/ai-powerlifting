import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { MasterFederation } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import {
  fetchFederations,
  getSettings,
  submitAthleteBasics,
  submitOnboardingProfile,
  type ProfileVisibility,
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

export interface OnboardingEditViewProps {
  testID?: string
}

export function OnboardingEditView({ testID = 'onboarding-edit-view' }: OnboardingEditViewProps) {
  const colors = useThemeColors()
  const { readOnly, refresh } = useEntry()
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [federations, setFederations] = useState<MasterFederation[]>([])
  const [loading, setLoading] = useState(true)
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingBasics, setSavingBasics] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [displayName, setDisplayName] = useState('')
  const [bio, setBio] = useState('')
  const [visibility, setVisibility] = useState<ProfileVisibility>('private')
  const [selectedFederations, setSelectedFederations] = useState<string[]>([])

  const [sex, setSex] = useState<'male' | 'female' | ''>('')
  const [country, setCountry] = useState('')
  const [region, setRegion] = useState('')
  const [bodyweight, setBodyweight] = useState('')
  const [squat, setSquat] = useState('')
  const [bench, setBench] = useState('')
  const [deadlift, setDeadlift] = useState('')
  const [maxesDate, setMaxesDate] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextSettings, federationList] = await Promise.all([
        getSettings(),
        fetchFederations().catch(() => [] as MasterFederation[]),
      ])
      setSettings(nextSettings)
      setFederations(federationList)
      setDisplayName(nextSettings.display_name)
      setBio(nextSettings.bio)
      setVisibility(nextSettings.profile_visibility)
      setSelectedFederations(nextSettings.federations ?? [])
      setSex(nextSettings.sex ?? '')
      setCountry(nextSettings.ranking_country ?? '')
      setRegion(nextSettings.ranking_region ?? '')
      setBodyweight(nextSettings.bodyweight_kg != null ? String(nextSettings.bodyweight_kg) : '')
      setSquat(nextSettings.training_maxes ? String(nextSettings.training_maxes.squat_kg) : '')
      setBench(nextSettings.training_maxes ? String(nextSettings.training_maxes.bench_kg) : '')
      setDeadlift(nextSettings.training_maxes ? String(nextSettings.training_maxes.deadlift_kg) : '')
      setMaxesDate(nextSettings.maxes_date ?? '')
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

  const activeFederations = useMemo(
    () => federations.filter(federation => federation.status === 'active'),
    [federations],
  )

  const locked = readOnly || !settings

  const saveProfile = useCallback(async () => {
    if (!settings || savingProfile || locked) return
    if (!displayName.trim()) {
      setError(t('ownProfile.displayNameRequired'))
      return
    }
    setSavingProfile(true)
    setError(null)
    setNotice(null)
    try {
      const next = await submitOnboardingProfile({
        display_name: displayName.trim(),
        bio: bio.trim(),
        profile_visibility: visibility,
        federations: selectedFederations,
      })
      setSettings(next)
      setNotice(t('ownProfile.saved'))
      void refresh()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('settings.saveFailed'))
    } finally {
      setSavingProfile(false)
    }
  }, [settings, savingProfile, locked, displayName, bio, visibility, selectedFederations, refresh])

  const saveBasics = useCallback(async () => {
    if (!settings || savingBasics || locked) return
    if (!sex) {
      setError(t('settings.basicsSexRequired'))
      return
    }
    const bw = Number(bodyweight)
    const sq = Number(squat)
    const be = Number(bench)
    const dl = Number(deadlift)
    if (!Number.isFinite(bw) || bw <= 0) {
      setError(t('settings.basicsBodyweightRequired'))
      return
    }
    if (!Number.isFinite(sq) || !Number.isFinite(be) || !Number.isFinite(dl)) {
      setError(t('settings.basicsMaxesRequired'))
      return
    }
    setSavingBasics(true)
    setError(null)
    setNotice(null)
    try {
      const next = await submitAthleteBasics({
        sex,
        country: country.trim() || null,
        region: region.trim() || null,
        bodyweight_kg: bw,
        training_maxes: { squat_kg: sq, bench_kg: be, deadlift_kg: dl },
        maxes_date: maxesDate.trim() || undefined,
      })
      setSettings(next)
      setNotice(t('settings.basicsSaved'))
      void refresh()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('settings.saveFailed'))
    } finally {
      setSavingBasics(false)
    }
  }, [settings, savingBasics, locked, sex, bodyweight, squat, bench, deadlift, country, region, maxesDate, refresh])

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
        <ErrorNote message={error ?? t('settings.loadFailed')} />
        <PrimaryButton label={t('common.retry')} onPress={() => { void load() }} testID="onboarding-edit-retry" />
      </View>
    )
  }

  return (
    <ScrollView testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <ErrorNote message={error} />
      {notice && !error ? <StatusPill label={notice} tone="success" testID="onboarding-edit-saved" /> : null}
      {locked ? <StatusPill label={t('settings.readOnlyAccess')} tone="muted" /> : null}

      <FormCard title={t('settings.onboardingProfile')} testID="onboarding-edit-profile">
        <TextInputField
          label={t('ownProfile.displayName')}
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={80}
          editable={!locked}
          testID="onboarding-edit-display-name"
        />
        <TextInputField
          label={t('ownProfile.bio')}
          value={bio}
          onChangeText={setBio}
          multiline
          maxLength={280}
          editable={!locked}
          testID="onboarding-edit-bio"
        />
        <FieldLabel label={t('ownProfile.visibility')} colors={colors} />
        <SegmentedPicker<ProfileVisibility>
          value={visibility}
          onChange={setVisibility}
          disabled={locked}
          testID="onboarding-edit-visibility"
          options={[
            { value: 'private', label: t('settings.private') },
            { value: 'public', label: t('settings.public') },
          ]}
        />
        <View style={styles.chipWrap}>
          {activeFederations.map(federation => {
            const value = federation.abbreviation || federation.name
            const active = selectedFederations.includes(value)
            return (
              <Chip
                key={value}
                label={federation.abbreviation ? `${federation.name} (${federation.abbreviation})` : federation.name}
                active={active}
                disabled={locked}
                onPress={() => {
                  setSelectedFederations(current =>
                    current.includes(value) ? current.filter(item => item !== value) : [...current, value],
                  )
                }}
                testID={`onboarding-edit-federation-${value}`}
              />
            )
          })}
        </View>
        <PrimaryButton
          label={t('settings.saveOnboardingProfile')}
          onPress={() => { void saveProfile() }}
          disabled={locked || savingProfile}
          busy={savingProfile}
          testID="onboarding-edit-save-profile"
        />
      </FormCard>

      <FormCard title={t('settings.onboardingBasics')} testID="onboarding-edit-basics">
        <FieldLabel label={t('settings.basicsSex')} colors={colors} />
        <SegmentedPicker<'male' | 'female'>
          value={sex || null}
          onChange={setSex}
          disabled={locked}
          testID="onboarding-edit-sex"
          options={[
            { value: 'male', label: t('settings.sexMale') },
            { value: 'female', label: t('settings.sexFemale') },
          ]}
        />
        <TextInputField
          label={t('settings.rankingCountry')}
          value={country}
          onChangeText={setCountry}
          editable={!locked}
          testID="onboarding-edit-country"
        />
        <TextInputField
          label={t('settings.rankingRegion')}
          value={region}
          onChangeText={setRegion}
          editable={!locked}
          testID="onboarding-edit-region"
        />
        <TextInputField
          label={t('settings.basicsBodyweight')}
          value={bodyweight}
          onChangeText={setBodyweight}
          keyboardType="decimal-pad"
          editable={!locked}
          testID="onboarding-edit-bodyweight"
        />
        <View style={styles.maxesRow}>
          <View style={styles.maxesField}>
            <TextInputField
              label={t('publicProfile.squat')}
              value={squat}
              onChangeText={setSquat}
              keyboardType="decimal-pad"
              editable={!locked}
              testID="onboarding-edit-squat"
            />
          </View>
          <View style={styles.maxesField}>
            <TextInputField
              label={t('publicProfile.bench')}
              value={bench}
              onChangeText={setBench}
              keyboardType="decimal-pad"
              editable={!locked}
              testID="onboarding-edit-bench"
            />
          </View>
          <View style={styles.maxesField}>
            <TextInputField
              label={t('publicProfile.deadlift')}
              value={deadlift}
              onChangeText={setDeadlift}
              keyboardType="decimal-pad"
              editable={!locked}
              testID="onboarding-edit-deadlift"
            />
          </View>
        </View>
        <TextInputField
          label={t('settings.basicsMaxesDate')}
          value={maxesDate}
          onChangeText={setMaxesDate}
          editable={!locked}
          testID="onboarding-edit-maxes-date"
        />
        <PrimaryButton
          label={t('settings.saveOnboardingBasics')}
          onPress={() => { void saveBasics() }}
          disabled={locked || savingBasics}
          busy={savingBasics}
          testID="onboarding-edit-save-basics"
        />
      </FormCard>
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
  maxesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  maxesField: {
    flex: 1,
  },
})
