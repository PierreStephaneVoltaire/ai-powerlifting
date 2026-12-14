import { Box, Button, Group, Text } from '@mantine/core'
import { useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bot, Settings } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { useSettingsStore } from '@/store/settingsStore'
import { useUiStore } from '@/store/uiStore'
import { sectionTitleKey } from './navItems'
import { useOwnNickname } from './useOwnNickname'
import { UploadIndicator } from './UploadIndicator'

export default function TopBar() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { unit, toggleUnit } = useSettingsStore()
  const { openDrawer } = useUiStore()
  const location = useLocation()
  const ownNickname = useOwnNickname()
  const titleKey = sectionTitleKey(location.pathname, ownNickname)
  const sectionTitle = titleKey ? t(titleKey, { defaultValue: '' }) : ''

  return (
    <Group justify="space-between" h="100%" px="md" data-testid="topbar">
      <Group gap="xs" wrap="nowrap" hiddenFrom="md" style={{ minWidth: 0 }}>
        <Text fw={800} fz="sm" lh={1} style={{ letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
          NoLift
        </Text>
        {sectionTitle ? (
          <>
            <Box style={{ background: 'var(--border-subtle)', height: 14, width: 1, flex: '0 0 auto' }} />
            <Text fz="xs" c="var(--text-secondary)" truncate>{sectionTitle}</Text>
          </>
        ) : null}
      </Group>

      <Group gap="xs" ml="auto">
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
