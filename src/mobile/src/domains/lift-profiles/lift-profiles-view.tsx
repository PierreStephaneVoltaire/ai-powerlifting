import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import type { LiftProfile } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'
import { useThemeColors } from '@/theme/colors'
import { firstParam } from '@/lib/route-params'
import { ActionButton, ChoiceChips, NumberField, TextField } from '@/domains/competitions'
import {
  estimateLiftProfileStimulus,
  fetchE1rmMultiplierSuggestions,
  fetchProgram,
  suggestLiftProfile,
  updateLiftProfiles,
} from './api'
import {
  clampCoefficient,
  clampMultiplier,
  defaultLiftProfile,
  liftProfileFields,
  lockedValue,
  missingOptions,
  normalizeLiftProfile,
  suggestionDifference,
} from './lift-profile'
import {
  LIFT_PROFILE_DISCIPLINES,
  type LiftProfileDiscipline,
  VOLUME_TOLERANCE_OPTIONS,
} from './lift-profile-options'

const DISCIPLINE_KEY: Record<LiftProfileDiscipline, StringKey> = {
  bench: 'liftProfiles.bench',
  squat: 'liftProfiles.squat',
  deadlift: 'liftProfiles.deadlift',
}


export function LiftProfilesView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const params = useLocalSearchParams<{ lift?: string | string[] }>()
  const paramLift = firstParam(params.lift)
  const discipline: LiftProfileDiscipline = LIFT_PROFILE_DISCIPLINES.includes(paramLift as LiftProfileDiscipline)
    ? (paramLift as LiftProfileDiscipline)
    : 'squat'
  const [profiles, setProfiles] = useState<Record<LiftProfileDiscipline, LiftProfile>>(() => ({
    bench: defaultLiftProfile('bench'),
    squat: defaultLiftProfile('squat'),
    deadlift: defaultLiftProfile('deadlift'),
  }))
  const [saved, setSaved] = useState<Record<LiftProfileDiscipline, LiftProfile>>(() => ({
    bench: defaultLiftProfile('bench'),
    squat: defaultLiftProfile('squat'),
    deadlift: defaultLiftProfile('deadlift'),
  }))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [suggestRunning, setSuggestRunning] = useState(false)
  const [suggestion, setSuggestion] = useState<{ options: Record<string, string>; changed: string[] } | null>(null)
  const [multiplierSuggestions, setMultiplierSuggestions] = useState<number[]>([])
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const program = await fetchProgram()
        if (!active) return
        const normalized = {
          bench: normalizeLiftProfile('bench', program.lift_profiles?.bench),
          squat: normalizeLiftProfile('squat', program.lift_profiles?.squat),
          deadlift: normalizeLiftProfile('deadlift', program.lift_profiles?.deadlift),
        }
        setProfiles(normalized)
        setSaved(normalized)
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [reloadToken])

  const profile = profiles[discipline]
  const dirty = useMemo(() => JSON.stringify(profiles) !== JSON.stringify(saved), [profiles, saved])
  const missing = useMemo(() => missingOptions(discipline, profile.options ?? {}), [discipline, profile.options])
  const fields = useMemo(() => liftProfileFields(discipline), [discipline])

  const patchProfile = useCallback((key: keyof LiftProfile, value: unknown) => {
    setProfiles((previous) => ({
      ...previous,
      [discipline]: { ...previous[discipline], [key]: value },
    }))
  }, [discipline])

  const patchOptions = useCallback((key: string, value: string) => {
    setProfiles((previous) => {
      const current = previous[discipline]
      const options = { ...(current.options ?? {}) }
      if (value) options[key] = value
      else delete options[key]
      return { ...previous, [discipline]: { ...current, options } }
    })
  }, [discipline])

  const loadMultiplierSuggestions = useCallback(async () => {
    try {
      const suggestions = await fetchE1rmMultiplierSuggestions(discipline)
      const values = suggestions
        .map((item) => item.suggested_multiplier)
        .filter((value) => Number.isFinite(value))
      setMultiplierSuggestions(values)
    } catch {
      setMultiplierSuggestions([])
    }
  }, [discipline])

  const runSuggest = useCallback(async () => {
    if (suggestRunning) return
    setSuggestRunning(true)
    try {
      const result = await suggestLiftProfile(discipline, profile)
      setSuggestion({
        options: result.options ?? {},
        changed: result.changed ?? [],
      })
      await loadMultiplierSuggestions()
    } finally {
      setSuggestRunning(false)
    }
  }, [suggestRunning, discipline, profile, loadMultiplierSuggestions])

  const applySuggestion = useCallback(() => {
    if (!suggestion) return
    setProfiles((previous) => {
      const current = previous[discipline]
      return {
        ...previous,
        [discipline]: {
          ...current,
          options: { ...(current.options ?? {}), ...suggestion.options },
        },
      }
    })
    setSuggestion(null)
  }, [suggestion, discipline])

  const multiplierSuggestion = multiplierSuggestions.length > 0
    ? Math.round((multiplierSuggestions.reduce((sum, value) => sum + value, 0) / multiplierSuggestions.length) * 100) / 100
    : null
  const showMultiplierSuggestion = multiplierSuggestion != null
    && (profile.e1rm_multiplier == null || suggestionDifference(profile.e1rm_multiplier, multiplierSuggestion) >= 0.01)

  const save = useCallback(async () => {
    if (saving) return
    setSaving(true)
    setSaveFailed(false)
    try {
      const normalized = {
        bench: normalizeLiftProfile('bench', profiles.bench),
        squat: normalizeLiftProfile('squat', profiles.squat),
        deadlift: normalizeLiftProfile('deadlift', profiles.deadlift),
      }
      await updateLiftProfiles({
        bench: normalized.bench,
        squat: normalized.squat,
        deadlift: normalized.deadlift,
      })
      setProfiles(normalized)
      setSaved(normalized)
      setReloadToken((token) => token + 1)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }, [profiles, saving])

  const estimateStimulus = useCallback(async () => {
    if (missing.length > 0) return
    try {
      const coefficient = await estimateLiftProfileStimulus(discipline, profile)
      patchProfile('stimulus_coefficient', clampCoefficient(coefficient))
    } catch {
      setSaveFailed(true)
    }
  }, [missing.length, discipline, profile, patchProfile])

  const segment = (
    <View style={styles.segment}>
      {LIFT_PROFILE_DISCIPLINES.map((item) => {
        const active = item === discipline
        return (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            testID={`lift-profile-segment-${item}`}
            onPress={() => {
              if (item !== discipline) router.replace('/lift-profiles/' + item)
            }}
            style={({ pressed }) => [
              styles.segmentItem,
              {
                backgroundColor: active ? colors.accent : colors.bgElevated,
                borderColor: active ? colors.accent : colors.borderSubtle,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              style={{
                color: active ? colors.onAccent : colors.textSecondary,
                fontSize: 13,
                fontWeight: '700',
              }}
            >
              {t(DISCIPLINE_KEY[item])}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )

  return (
    <ScrollView style={[styles.screen, { backgroundColor: colors.bgBase }]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {segment}
      {loading ? (
        <View style={styles.centerBlock}>
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
        </View>
      ) : error ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.destructive, fontSize: 14 }}>{t('liftProfiles.loadFailed')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="lift-profiles-retry"
            onPress={() => setReloadToken((token) => token + 1)}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.body}>
          <View style={styles.actionsRow}>
            <ActionButton
              label={t('liftProfiles.suggest')}
              onPress={() => void runSuggest()}
              disabled={readOnly || suggestRunning}
              loading={suggestRunning}
              testID="lift-profiles-suggest"
            />
            <ActionButton
              label={t('liftProfiles.save')}
              variant="primary"
              onPress={() => void save()}
              disabled={readOnly || !dirty || saving}
              loading={saving}
              testID="lift-profiles-save"
            />
          </View>
          {dirty ? (
            <Text style={{ color: colors.statusSkipped, fontSize: 12 }}>
              {t('common.unsavedChanges')}
            </Text>
          ) : null}
          {saveFailed ? (
            <Text style={{ color: colors.destructive, fontSize: 13 }}>
              {t('liftProfiles.saveFailed')}
            </Text>
          ) : null}

          {suggestion ? (
            <View style={[styles.suggestionBox, { borderColor: colors.accent, backgroundColor: colors.bgElevated }]}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                {t('liftProfiles.suggestionTitle')}
              </Text>
              {suggestion.changed.length > 0 ? (
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                  {suggestion.changed.join(', ')}
                </Text>
              ) : (
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                  {t('liftProfiles.noChanges')}
                </Text>
              )}
              <View style={styles.actionsRow}>
                <ActionButton
                  label={t('liftProfiles.applySuggestion')}
                  variant="primary"
                  onPress={applySuggestion}
                  testID="lift-profiles-apply-suggestion"
                />
                <ActionButton
                  label={t('common.cancel')}
                  onPress={() => setSuggestion(null)}
                  testID="lift-profiles-dismiss-suggestion"
                />
              </View>
            </View>
          ) : null}

          <TextField
            label={t('liftProfiles.notes')}
            value={profile.notes ?? ''}
            onValueChange={(value) => patchProfile('notes', value)}
            disabled={readOnly}
            multiline
            testID="lift-profile-notes"
          />

          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('liftProfiles.technique')}
          </Text>
          {fields.map((field) => {
            const locked = lockedValue(field, profile.options ?? {})
            const value = locked ?? (profile.options?.[field.key] as string | undefined) ?? ''
            const options = [{ value: '', label: '—' }, ...field.options]
            return (
              <ChoiceChips
                key={field.key}
                options={options}
                value={value}
                onSelect={(next) => patchOptions(field.key, next)}
                disabled={readOnly || locked != null}
                testID={`lift-profile-field-${field.key}`}
              />
            )
          })}

          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('liftProfiles.volumeTolerance')}
          </Text>
          <ChoiceChips
            options={VOLUME_TOLERANCE_OPTIONS}
            value={profile.volume_tolerance ?? ''}
            onSelect={(value) => patchProfile('volume_tolerance', value || undefined)}
            disabled={readOnly}
            testID="lift-profile-volume-tolerance"
          />

          <View style={styles.inputRow}>
            <NumberField
              label={t('liftProfiles.e1rmMultiplier')}
              value={profile.e1rm_multiplier ?? null}
              onValueChange={(value) => patchProfile('e1rm_multiplier', value != null ? clampMultiplier(value) : undefined)}
              disabled={readOnly}
              testID="lift-profile-e1rm-multiplier"
            />
            <NumberField
              label={t('liftProfiles.stimulusCoefficient')}
              value={profile.stimulus_coefficient ?? null}
              onValueChange={(value) => patchProfile('stimulus_coefficient', value != null ? clampCoefficient(value) : undefined)}
              disabled={readOnly}
              testID="lift-profile-stimulus-coefficient"
            />
          </View>
          {showMultiplierSuggestion ? (
            <View style={styles.actionsRow}>
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                {t('liftProfiles.multiplierSuggestion', { value: String(multiplierSuggestion) })}
              </Text>
              <ActionButton
                label={t('liftProfiles.applySuggestion')}
                onPress={() => patchProfile('e1rm_multiplier', clampMultiplier(multiplierSuggestion ?? 1))}
                testID="lift-profile-apply-multiplier-suggestion"
              />
            </View>
          ) : null}
          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('liftProfiles.recovery')}
          </Text>
          <View style={styles.inputRow}>
            <NumberField
              label={t('liftProfiles.recoveryDays')}
              value={profile.recovery_half_life_days ?? null}
              onValueChange={(value) => patchProfile('recovery_half_life_days', value != null ? Math.max(1, Math.min(42, Math.round(value))) : null)}
              disabled={readOnly}
              testID="lift-profile-recovery-days"
            />
          </View>
          <ChoiceChips
            options={[{ value: '', label: t('common.auto') }, { value: 'manual_override', label: t('liftProfiles.manualOverride') }]}
            value={profile.recovery_half_life_source === 'manual_override' ? 'manual_override' : ''}
            onSelect={(value) => patchProfile('recovery_half_life_source', value === 'manual_override' ? 'manual_override' : undefined)}
            disabled={readOnly}
            testID="lift-profile-recovery-source"
          />

          <View style={styles.actionsRow}>
            <ActionButton
              label={t('liftProfiles.estimateStimulus')}
              onPress={() => void estimateStimulus()}
              disabled={readOnly || missing.length > 0}
              testID="lift-profile-estimate-stimulus"
            />
          </View>
          {missing.length > 0 ? (
            <Text style={{ color: colors.statusSkipped, fontSize: 12 }}>
              {t('liftProfiles.missingOptions', { count: String(missing.length) })}
            </Text>
          ) : null}
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  segment: {
    flexDirection: 'row',
    gap: 8,
  },
  segmentItem: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    gap: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  suggestionBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  centerBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  retryButton: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
})
