import { useAuth } from '@/auth/AuthProvider'
import { routePermission } from '@/auth/routes'
import { useLocation, NavLink as RouterNavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  NavLink,
  Menu,
  Stack,
  Group,
  ScrollArea,
  Box,
  Text,
  UnstyledButton,
} from '@mantine/core'
import { MoreHorizontal } from 'lucide-react'
import {
  DESKTOP_NAV_ITEMS,
  MOBILE_MAIN_ITEMS,
  MOBILE_MORE_ITEMS,
  resolveActiveNavItem,
  type NavItem,
} from './navItems'
import { useOwnNickname } from './useOwnNickname'

interface SidebarProps {
  mobile?: boolean
}

function visibleItems(items: NavItem[], permissions: string[]): NavItem[] {
  return items.filter((item) => !routePermission(item.to) || permissions.includes(routePermission(item.to)!))
}


function DesktopSidebar() {
  const { t } = useTranslation()
  const location = useLocation()
  const { permissions } = useAuth()
  const ownNickname = useOwnNickname()
  const items = visibleItems(DESKTOP_NAV_ITEMS, permissions)
  const activeItem = resolveActiveNavItem(items, location.pathname, ownNickname)

  return (
    <Box
      h="calc(var(--app-viewport-height, 100dvh) - var(--app-header-height, 60px))"
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
    >
      <ScrollArea offsetScrollbars style={{ minHeight: 0, flex: 1 }}>
        <Stack gap={4} p={12}>
          {items.map((item) => {
            const { to, icon: Icon, labelKey, defaultLabel, testId } = item
            const label = defaultLabel ? t(labelKey, { defaultValue: defaultLabel }) : t(labelKey)
            const isActive = item === activeItem

            return (
              <NavLink
                key={to}
                component={RouterNavLink}
                to={to}
                end={to === '/'}
                label={label}
                leftSection={<Icon size={16} />}
                active={isActive}
                variant="subtle"
                className="if-sidebar-link"
                data-testid={`desktop-nav-${testId}`}
                styles={{
                  label: {
                    fontSize: 13,
                    fontWeight: 500,
                  },
                }}
              />
            )
          })}
        </Stack>
      </ScrollArea>
    </Box>
  )
}

function MobileMoreMenu() {
  const { t } = useTranslation()
  const location = useLocation()
  const { permissions } = useAuth()
  const ownNickname = useOwnNickname()
  const items = visibleItems(MOBILE_MORE_ITEMS, permissions)
  const activeItem = resolveActiveNavItem(items, location.pathname, ownNickname)
  const isMoreActive = activeItem !== null

  return (
    <Menu shadow="md" position="top-end" withArrow offset={8}>
      <Menu.Target>
        <UnstyledButton
          aria-label={t('nav.more')}
          data-active={isMoreActive || undefined}
          data-testid="mobile-nav-more"
          style={{
            display: 'flex',
            flex: '1 1 0',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            minHeight: 48,
            minWidth: 0,
            padding: '6px 4px',
            borderRadius: 8,
            color: isMoreActive ? 'var(--text-primary)' : 'var(--text-secondary)',
            background: isMoreActive ? 'var(--accent-blue-dim)' : 'transparent',
          }}
        >
          <MoreHorizontal size={22} strokeWidth={2} style={{ display: 'block' }} />
          <Text fz={10} fw={600} lh={1} ta="center" style={{ width: '100%' }}>{t('nav.more')}</Text>
        </UnstyledButton>
      </Menu.Target>

      <Menu.Dropdown style={{ maxHeight: 'calc(var(--app-viewport-height, 100dvh) - 96px)', overflowY: 'auto' }}>
        {items.map((item) => {
          const { to, icon: Icon, labelKey, defaultLabel } = item
          const label = defaultLabel ? t(labelKey, { defaultValue: defaultLabel }) : t(labelKey)
          const isActive = item === activeItem

          return (
            <Menu.Item
              key={to}
              component={RouterNavLink}
              to={to}
              leftSection={<Icon size={16} />}
              color={isActive ? 'blue' : undefined}
            >
              {label}
            </Menu.Item>
          )
        })}
      </Menu.Dropdown>
    </Menu>
  )
}

function MobileSidebar() {
  const { t } = useTranslation()
  const location = useLocation()
  const { permissions } = useAuth()
  const ownNickname = useOwnNickname()
  const items = visibleItems(MOBILE_MAIN_ITEMS, permissions)
  const activeItem = resolveActiveNavItem(items, location.pathname, ownNickname)

  return (
    <Group justify="space-around" wrap="nowrap" p={6} style={{ height: '100%' }}>
      {items.map((item) => {
        const { to, icon: Icon, labelKey, testId } = item
        const label = t(labelKey)
        const isActive = item === activeItem

        return (
          <UnstyledButton
            key={to}
            component={RouterNavLink}
            to={to}
            end={to === '/'}
            aria-label={label}
            data-active={isActive || undefined}
            data-testid={`mobile-nav-${testId}`}
            style={{
              display: 'flex',
              flex: '1 1 0',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              minHeight: 48,
              minWidth: 0,
              padding: '6px 4px',
              borderRadius: 8,
              color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
              background: isActive ? 'var(--accent-blue-dim)' : 'transparent',
            }}
          >
            <Icon size={22} strokeWidth={2} style={{ display: 'block' }} />
            <Text fz={10} fw={600} lh={1} ta="center" style={{ width: '100%' }}>{label}</Text>
          </UnstyledButton>
        )
      })}
      <MobileMoreMenu />
    </Group>
  )
}

export default function Sidebar({ mobile = false }: SidebarProps) {
  return mobile ? <MobileSidebar /> : <DesktopSidebar />
}
