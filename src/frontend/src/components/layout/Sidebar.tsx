import { useAuth } from '@/auth/AuthProvider'
import { routePermission } from '@/auth/routes'
import { useLocation, NavLink as RouterNavLink } from 'react-router-dom'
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
import {
  LayoutDashboard,
  Calendar,
  Wrench,
  Activity,
  Info,
  MoreHorizontal,
  ClipboardList,
  BookOpen,
  User,
  Search,
  Trophy,
  Settings,
  Bot,
  Sliders,
} from 'lucide-react'

interface SidebarProps {
  mobile?: boolean
}

interface NavItem {
  to: string
  icon: React.ComponentType<any>
  labelKey: string
  defaultLabel?: string
  testId: string
  activePaths?: string[]
}

const DESKTOP_NAV_ITEMS: NavItem[] = [
  { to: '/', icon: LayoutDashboard, labelKey: 'nav.dashboard', testId: 'dashboard' },
  { to: '/sessions', icon: Calendar, labelKey: 'nav.sessions', testId: 'sessions' },
  { to: '/designer', icon: ClipboardList, labelKey: 'nav.designer', testId: 'designer' },
  { to: '/analysis', icon: Activity, labelKey: 'nav.analysis', testId: 'analysis' },
  { to: '/analysis/custom-frames', icon: Sliders, labelKey: 'nav.customFrames', defaultLabel: 'Custom Metrics', testId: 'custom-frames' },
  { to: '/log', icon: BookOpen, labelKey: 'nav.log', testId: 'log', activePaths: ['/log', '/notes', '/supplements', '/biometrics', '/diet'] },
  { to: '/tools', icon: Wrench, labelKey: 'nav.tools', testId: 'tools', activePaths: ['/tools', '/rankings'] },
  { to: '/profile', icon: User, labelKey: 'nav.profile', testId: 'profile' },
  { to: '/assistant', icon: Bot, labelKey: 'nav.assistant', testId: 'assistant' },
  { to: '/settings', icon: Settings, labelKey: 'nav.settings', testId: 'settings' },
  { to: '/profiles', icon: Search, labelKey: 'nav.search', testId: 'search' },
  { to: '/designer/competitions', icon: Trophy, labelKey: 'nav.competitions', testId: 'competitions' },
  { to: '/about', icon: Info, labelKey: 'nav.about', testId: 'about' },
]

const MOBILE_MAIN_ITEMS: NavItem[] = [
  { to: '/', icon: LayoutDashboard, labelKey: 'nav.dashboard', testId: 'dashboard' },
  { to: '/sessions', icon: Calendar, labelKey: 'nav.sessions', testId: 'sessions' },
  { to: '/analysis', icon: Activity, labelKey: 'nav.analysis', testId: 'analysis' },
  { to: '/log', icon: BookOpen, labelKey: 'nav.log', testId: 'log', activePaths: ['/log', '/notes', '/supplements', '/biometrics', '/diet'] },
]

const MOBILE_MORE_ITEMS: NavItem[] = [
  { to: '/designer', icon: ClipboardList, labelKey: 'nav.designer', testId: 'designer' },
  { to: '/analysis/custom-frames', icon: Sliders, labelKey: 'nav.customFrames', defaultLabel: 'Custom Metrics', testId: 'custom-frames' },
  { to: '/tools', icon: Wrench, labelKey: 'nav.tools', testId: 'tools', activePaths: ['/tools', '/rankings'] },
  { to: '/profile', icon: User, labelKey: 'nav.profile', testId: 'profile' },
  { to: '/assistant', icon: Bot, labelKey: 'nav.assistant', testId: 'assistant' },
  { to: '/settings', icon: Settings, labelKey: 'nav.settings', testId: 'settings' },
  { to: '/profiles', icon: Search, labelKey: 'nav.search', testId: 'search' },
  { to: '/designer/competitions', icon: Trophy, labelKey: 'nav.competitions', testId: 'competitions' },
  { to: '/about', icon: Info, labelKey: 'nav.about', testId: 'about' },
]

function isActiveItem(item: NavItem, pathname: string): boolean {
  const paths = item.activePaths ?? [item.to]
  return paths.some((path) => (
    path === '/'
      ? pathname === '/'
      : pathname === path || pathname.startsWith(`${path}/`)
  ))
}

function DesktopSidebar() {
  const { t } = useTranslation()
  const location = useLocation()
  const { permissions } = useAuth()
  const visible = (item: NavItem) => !routePermission(item.to) || permissions.includes(routePermission(item.to)!)

  return (
    <Box
      h="calc(var(--app-viewport-height, 100dvh) - 60px)"
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
    >
      <ScrollArea offsetScrollbars style={{ minHeight: 0, flex: 1 }}>
        <Stack gap={4} p={12}>
          {DESKTOP_NAV_ITEMS.filter(visible).map((item) => {
            const { to, icon: Icon, labelKey, defaultLabel, testId } = item
            const label = defaultLabel ? t(labelKey, { defaultValue: defaultLabel }) : t(labelKey)
            const isActive = isActiveItem(item, location.pathname)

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
  const visible = (item: NavItem) => !routePermission(item.to) || permissions.includes(routePermission(item.to)!)
  const isMoreActive = MOBILE_MORE_ITEMS.some((item) => isActiveItem(item, location.pathname))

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
        {MOBILE_MORE_ITEMS.filter(visible).map((item) => {
          const { to, icon: Icon, labelKey, defaultLabel } = item
          const label = defaultLabel ? t(labelKey, { defaultValue: defaultLabel }) : t(labelKey)
          const isActive = isActiveItem(item, location.pathname)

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
  const visible = (item: NavItem) => !routePermission(item.to) || permissions.includes(routePermission(item.to)!)

  return (
    <Group justify="space-around" wrap="nowrap" p={6} style={{ height: '100%' }}>
      {MOBILE_MAIN_ITEMS.filter(visible).map((item) => {
        const { to, icon: Icon, labelKey, testId } = item
        const label = t(labelKey)
        const isActive = isActiveItem(item, location.pathname)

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
