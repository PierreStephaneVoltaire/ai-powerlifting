import { Button, Group } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Bot, Settings } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { useSettingsStore } from '@/store/settingsStore'
import { useUiStore } from '@/store/uiStore'
import { UploadIndicator } from './UploadIndicator'

export default function TopBar() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { unit, toggleUnit } = useSettingsStore()
  const { openDrawer } = useUiStore()

  return (
    <Group justify="flex-end" h="100%" px="md" data-testid="topbar">
      <Group gap="xs">
        <UploadIndicator />
        <Button variant="subtle" size="sm" onClick={toggleUnit} data-testid="unit-toggle">
          {unit.toUpperCase()}
        </Button>

        {user && (
          <Button
            variant="subtle"
            color="grape"
            size="sm"
            aria-label={t('assistant.globalChat')}
            title={t('assistant.globalChat')}
            onClick={() => openDrawer('assistant')}
            data-testid="global-assistant-button"
          >
            <Bot size={20} />
          </Button>
        )}

        <Button
          variant="subtle"
          size="sm"
          aria-label={t('nav.settings')}
          onClick={() => openDrawer('settings')}
          data-testid="settings-button"
        >
          <Settings size={20} />
        </Button>
      </Group>
    </Group>
  )
}
