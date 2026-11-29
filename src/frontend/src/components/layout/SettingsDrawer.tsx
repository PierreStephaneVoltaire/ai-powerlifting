import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Avatar,
  Button,
  Divider,
  Drawer,
  Group,
  SegmentedControl,
  Stack,
  Text,
} from '@mantine/core'
import { LogOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useUiStore } from '@/store/uiStore'
import { useSettingsStore, type Language, type Theme } from '@/store/settingsStore'
import { SUPPORTED_LANGUAGES } from '@/i18n'
import { useAuth } from '@/auth/AuthProvider'
import { getSettings, updateRankingLocation } from '@/api/settings'
import LoginOptions from '@/components/auth/LoginOptions'
import { RankingLocationFields } from '@/components/settings/RankingLocationFields'

export default function SettingsDrawer() {
  const { t } = useTranslation()
  const { drawerOpen, drawerType, closeDrawer, pushToast } = useUiStore()
  const { theme, setTheme, language, setLanguage } = useSettingsStore()
  const {
    user,
    loading,
    signOut,
    ranking_country: authRankingCountry,
    ranking_region: authRankingRegion,
    refreshAccess,
  } = useAuth('settings')
  const isOpen = drawerOpen && drawerType === 'settings'

  const [rankingCountry, setRankingCountry] = useState<string | null>(authRankingCountry)
  const [rankingRegion, setRankingRegion] = useState<string | null>(authRankingRegion)
  const [rankingSaving, setRankingSaving] = useState(false)

  useEffect(() => {
    setRankingCountry(authRankingCountry)
    setRankingRegion(authRankingRegion)
  }, [authRankingCountry, authRankingRegion])

  useEffect(() => {
    if (!isOpen || !user) return
    let active = true
    getSettings()
      .then((settings) => {
        if (!active) return
        setRankingCountry(settings.ranking_country)
        setRankingRegion(settings.ranking_region)
      })
      .catch(() => {})
    return () => { active = false }
  }, [isOpen, user])

  const handleRankingChange = useCallback(
    ({ country, region }: { country: string | null; region: string | null }) => {
      setRankingCountry(country)
      setRankingRegion(region)
    },
    [],
  )

  const saveRankingLocation = useCallback(async () => {
    if (!user) return
    setRankingSaving(true)
    try {
      await updateRankingLocation({
        ranking_country: rankingCountry,
        ranking_region: rankingRegion,
      })
      await refreshAccess()
      pushToast({ message: t('common.saved'), type: 'success' })
    } catch {
      pushToast({ message: t('settings.saveRankingsLocationFailed'), type: 'error' })
    } finally {
      setRankingSaving(false)
    }
  }, [user, rankingCountry, rankingRegion, refreshAccess, pushToast, t])

  const themeOptions: { value: Theme; label: string }[] = [
    { value: 'light', label: t('settings.theme.light') },
    { value: 'dark', label: t('settings.theme.dark') },
    { value: 'system', label: t('settings.theme.system') },
  ]

  return (
    <Drawer
      opened={isOpen}
      onClose={closeDrawer}
      title={t('settings.title')}
      position="right"
      size="sm"
      shadow="md"
      styles={{
        content: {
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
        },
        header: {
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
        },
      }}
    >
      <Stack gap="md">
        {loading ? (
          <Text size="xs" c="dimmed">{t('settings.loadingAccount')}</Text>
        ) : user ? (
          <Stack gap="xs">
            <Group gap="sm">
              <Avatar src={user.avatar} alt={user.username} size={32} radius="xl">
                {user.username[0]?.toUpperCase()}
              </Avatar>
              <Stack gap={0}>
                <Text size="sm" fw={600}>{user.username}</Text>
                <Text size="xs" c="dimmed">{t('settings.signedIn')}</Text>
              </Stack>
            </Group>
            <Button component={Link} to="/onboarding?edit=1" variant="light" onClick={closeDrawer}>
              {t('settings.editOnboarding')}
            </Button>
            <Button
              variant="light"
              color="red"
              size="sm"
              leftSection={<LogOut size={16} />}
              onClick={signOut}
              fullWidth
            >
              {t('settings.signOut')}
            </Button>
          </Stack>
        ) : (
          <LoginOptions compact />
        )}
        <Divider />
        <Stack gap={6}>
          <Text size="xs" fw={600} c="dimmed">{t('settings.appearance')}</Text>
          <SegmentedControl
            value={theme}
            onChange={(value) => setTheme(value as Theme)}
            data={themeOptions}
            fullWidth
            size="xs"
            data-testid="drawer-theme"
          />
        </Stack>
        <Stack gap={6}>
          <Text size="xs" fw={600} c="dimmed">{t('settings.language')}</Text>
          <SegmentedControl
            value={language}
            onChange={(value) => setLanguage(value as Language)}
            data={SUPPORTED_LANGUAGES.map((item) => ({ value: item.value, label: item.label }))}
            fullWidth
            size="xs"
            data-testid="drawer-language"
          />
        </Stack>
        {user && (
          <>
            <Divider />
            <Stack gap="xs">
              <Stack gap={2}>
                <Text size="xs" fw={600} c="dimmed">{t('settings.rankingsLocation')}</Text>
                <Text size="xs" c="dimmed">{t('settings.rankingsLocationDescription')}</Text>
              </Stack>
              <RankingLocationFields
                country={rankingCountry}
                region={rankingRegion}
                onChange={handleRankingChange}
                disabled={!isOpen}
              />
              <Button
                size="xs"
                variant="light"
                loading={rankingSaving}
                onClick={saveRankingLocation}
                data-testid="drawer-save-ranking-location"
              >
                {t('settings.saveRankingsLocation')}
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    </Drawer>
  )
}
