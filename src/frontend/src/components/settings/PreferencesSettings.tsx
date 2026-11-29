import { useCallback, useEffect, useState } from 'react'
import { Button, SegmentedControl, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { defaultBarWeightKgForUnit, useSettingsStore, type Language, type Theme } from '@/store/settingsStore'
import { SUPPORTED_LANGUAGES } from '@/i18n'
import { useProgramStore } from '@/store/programStore'
import { useAuth } from '@/auth/AuthProvider'
import { fromDisplayUnit, toDisplayUnit } from '@/utils/units'
import { WEEK_START_DAYS, weekStartForBlock } from '@/utils/weekStart'
import { AGE_CATEGORY_OPTIONS, type Sex, type WeekStartDay } from '@powerlifting/types'
import { getSettings, updateAgeClass, updateRankingLocation, type UserSettings } from '@/api/settings'
import { RankingLocationFields } from '@/components/settings/RankingLocationFields'

function SectionTitle({ children }: { children: string }) {
  return <Title order={4}>{children}</Title>
}

export default function PreferencesSettings() {
  const { t } = useTranslation()
  const {
    unit,
    theme,
    setTheme,
    language,
    setLanguage,
    sex,
    setSex,
    barWeightKg,
    setBarWeight,
    defaultSessionsView,
    setDefaultSessionsView,
  } = useSettingsStore()
  const { program, setSex: programSetSex, setWeekStartDay } = useProgramStore()
  const { user, readOnly, age_class: authAgeClass, refreshAccess } = useAuth('settings')
  const effectiveSex = program?.meta?.sex ?? sex

  const [rankingCountry, setRankingCountry] = useState<string | null>(null)
  const [rankingRegion, setRankingRegion] = useState<string | null>(null)
  const [rankingSaving, setRankingSaving] = useState(false)
  const [ageClass, setAgeClass] = useState<string>(authAgeClass || 'open')
  const [ageClassSaving, setAgeClassSaving] = useState(false)

  useEffect(() => {
    setAgeClass(authAgeClass || 'open')
  }, [authAgeClass])

  useEffect(() => {
    if (!user) return
    let current = true
    getSettings().then((settings) => {
      if (!current) return
      setRankingCountry(settings.ranking_country)
      setRankingRegion(settings.ranking_region)
      setAgeClass(settings.age_class || 'open')
    }).catch(() => {})
    return () => { current = false }
  }, [user])

  useEffect(() => {
    const programSex = program?.meta?.sex
    if (programSex && programSex !== sex) setSex(programSex)
  }, [program?.meta?.sex, setSex, sex])

  const saveRankingLocation = useCallback(async () => {
    if (!user) return
    setRankingSaving(true)
    try {
      await updateRankingLocation({ ranking_country: rankingCountry, ranking_region: rankingRegion })
      await refreshAccess()
    } catch {
      return
    } finally {
      setRankingSaving(false)
    }
  }, [user, rankingCountry, rankingRegion, refreshAccess])

  const saveAgeClass = useCallback(async () => {
    if (!user) return
    setAgeClassSaving(true)
    try {
      await updateAgeClass({ age_class: ageClass as UserSettings['age_class'] })
    } catch {
      return
    } finally {
      setAgeClassSaving(false)
    }
  }, [user, ageClass])

  const themeOptions: { value: Theme; label: string }[] = [
    { value: 'light', label: t('settings.theme.light') },
    { value: 'dark', label: t('settings.theme.dark') },
    { value: 'system', label: t('settings.theme.system') },
  ]

  return (
    <Stack gap="xl">
      <Stack gap="xs">
        <SectionTitle>{t('settings.appearance')}</SectionTitle>
        <SegmentedControl
          value={theme}
          onChange={(value) => setTheme(value as Theme)}
          data={themeOptions}
          fullWidth
          className="if-segmented"
        />
      </Stack>

      <Stack gap="xs">
        <SectionTitle>{t('settings.language')}</SectionTitle>
        <Text size="xs" c="dimmed">{t('settings.languageDescription')}</Text>
        <SegmentedControl
          value={language}
          onChange={(value) => setLanguage(value as Language)}
          data={SUPPORTED_LANGUAGES.map((item) => ({ value: item.value, label: item.label }))}
          fullWidth
          className="if-segmented"
          data-testid="settings-language"
        />
      </Stack>

      <Stack gap="md">
        <SectionTitle>{t('settings.trainingPreferences')}</SectionTitle>
        <Select
          label={t('settings.defaultSessionsView')}
          value={defaultSessionsView}
          onChange={(value) => value && setDefaultSessionsView(value as 'Month' | 'Agenda' | 'Compact')}
          data={[
            { label: t('settings.views.agenda'), value: 'Agenda' },
            { label: t('settings.views.month'), value: 'Month' },
            { label: t('settings.views.compact'), value: 'Compact' },
          ]}
          data-testid="settings-default-sessions-view"
        />
        <div>
          <Text size="sm" fw={500} mb="xs">{t('settings.sexLabel')}</Text>
          <SegmentedControl
            value={effectiveSex}
            onChange={(value) => {
              const next = value as Sex
              setSex(next)
              if (program) programSetSex(next).catch(console.error)
            }}
            data={[
              { label: t('settings.sex.male'), value: 'male' },
              { label: t('settings.sex.female'), value: 'female' },
            ]}
            fullWidth
            className="if-segmented"
            disabled={readOnly}
            data-testid="settings-sex"
          />
        </div>
        <Select
          label={t('settings.weekStart')}
          value={weekStartForBlock(program, 'current')}
          onChange={(value) => value && setWeekStartDay(value as WeekStartDay).catch(console.error)}
          data={WEEK_START_DAYS.map((day) => ({ value: day, label: day }))}
          disabled={readOnly}
          data-testid="settings-week-start"
        />
        <TextInput
          label={t('settings.barWeight', { unit })}
          description={t('settings.barWeightDescription')}
          type="number"
          value={toDisplayUnit(barWeightKg, unit)}
          onChange={(e) => setBarWeight(
            e.currentTarget.value !== ''
              ? fromDisplayUnit(Number(e.currentTarget.value), unit)
              : defaultBarWeightKgForUnit(unit),
          )}
          step={unit === 'kg' ? 0.25 : 0.5}
          disabled={readOnly}
          data-testid="settings-bar-weight"
        />
      </Stack>

      <Stack gap="xs">
        <SectionTitle>{t('settings.rankingsLocation')}</SectionTitle>
        <Text size="xs" c="dimmed">
          {t('settings.rankingsLocationDescription')}
        </Text>
        <RankingLocationFields
          country={rankingCountry}
          region={rankingRegion}
          onChange={({ country, region }) => { setRankingCountry(country); setRankingRegion(region) }}
        />
        <Button
          size="xs"
          variant="light"
          loading={rankingSaving}
          onClick={saveRankingLocation}
          data-testid="settings-save-ranking-location"
        >
          {t('settings.saveRankingsLocation')}
        </Button>
      </Stack>

      <Stack gap="xs">
        <SectionTitle>{t('settings.ageClass')}</SectionTitle>
        <Text size="xs" c="dimmed">{t('settings.ageClassDescription')}</Text>
        <Select
          label={t('settings.ageClass')}
          data={AGE_CATEGORY_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          value={ageClass}
          onChange={(value) => value && setAgeClass(value)}
          disabled={readOnly}
          data-testid="settings-age-class"
        />
        <Button
          size="xs"
          variant="light"
          loading={ageClassSaving}
          onClick={saveAgeClass}
          disabled={readOnly}
          data-testid="settings-save-age-class"
        >
          {t('settings.saveAgeClass')}
        </Button>
      </Stack>
    </Stack>
  )
}
