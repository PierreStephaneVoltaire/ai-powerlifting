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
import { useSettingsStore, type Language } from '@/store/settingsStore'
import { SUPPORTED_LANGUAGES } from '@/i18n'
import { useAuth } from '@/auth/AuthProvider'
import LoginOptions from '@/components/auth/LoginOptions'

export default function SettingsDrawer() {
  const { t } = useTranslation()
  const { drawerOpen, drawerType, closeDrawer } = useUiStore()
  const { language, setLanguage } = useSettingsStore()
  const { user, loading, signOut } = useAuth('settings')

  return (
    <Drawer
      opened={drawerOpen && drawerType === 'settings'}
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
      </Stack>
    </Drawer>
  )
}
