import type { ComponentType } from 'react'
import {
  LayoutDashboard,
  Calendar,
  Wrench,
  Activity,
  Info,
  ClipboardList,
  BookOpen,
  User,
  Search,
  Trophy,
  Settings,
  Bot,
  Sliders,
  Download,
} from 'lucide-react'

export interface NavItem {
  to: string
  icon: ComponentType<{ size?: number | string; strokeWidth?: number; style?: Record<string, unknown> }>
  labelKey: string
  defaultLabel?: string
  testId: string
  activePaths?: string[]
}

export const DESKTOP_NAV_ITEMS: NavItem[] = [
  { to: '/', icon: LayoutDashboard, labelKey: 'nav.dashboard', testId: 'dashboard' },
  { to: '/sessions', icon: Calendar, labelKey: 'nav.sessions', testId: 'sessions' },
  { to: '/designer', icon: ClipboardList, labelKey: 'nav.designer', testId: 'designer' },
  { to: '/analysis', icon: Activity, labelKey: 'nav.analysis', testId: 'analysis' },
  { to: '/analysis/custom-frames', icon: Sliders, labelKey: 'nav.customFrames', defaultLabel: 'Custom Metrics', testId: 'custom-frames' },
  { to: '/custom-exports', icon: Download, labelKey: 'nav.customExports', defaultLabel: 'Custom Exports', testId: 'custom-exports' },
  { to: '/log', icon: BookOpen, labelKey: 'nav.log', testId: 'log', activePaths: ['/log', '/notes', '/supplements', '/biometrics', '/diet'] },
  { to: '/tools', icon: Wrench, labelKey: 'nav.tools', testId: 'tools', activePaths: ['/tools', '/rankings'] },
  { to: '/profile', icon: User, labelKey: 'nav.profile', testId: 'profile' },
  { to: '/assistant', icon: Bot, labelKey: 'nav.assistant', testId: 'assistant' },
  { to: '/settings', icon: Settings, labelKey: 'nav.settings', testId: 'settings' },
  { to: '/profiles', icon: Search, labelKey: 'nav.search', testId: 'search' },
  { to: '/designer/competitions', icon: Trophy, labelKey: 'nav.competitions', testId: 'competitions' },
  { to: '/about', icon: Info, labelKey: 'nav.about', testId: 'about' },
]

export const MOBILE_MAIN_ITEMS: NavItem[] = [
  { to: '/', icon: LayoutDashboard, labelKey: 'nav.dashboard', testId: 'dashboard' },
  { to: '/sessions', icon: Calendar, labelKey: 'nav.sessions', testId: 'sessions' },
  { to: '/analysis', icon: Activity, labelKey: 'nav.analysis', testId: 'analysis' },
  { to: '/log', icon: BookOpen, labelKey: 'nav.log', testId: 'log', activePaths: ['/log', '/notes', '/supplements', '/biometrics', '/diet'] },
]

export const MOBILE_MORE_ITEMS: NavItem[] = [
  { to: '/designer', icon: ClipboardList, labelKey: 'nav.designer', testId: 'designer' },
  { to: '/analysis/custom-frames', icon: Sliders, labelKey: 'nav.customFrames', defaultLabel: 'Custom Metrics', testId: 'custom-frames' },
  { to: '/custom-exports', icon: Download, labelKey: 'nav.customExports', defaultLabel: 'Custom Exports', testId: 'custom-exports' },
  { to: '/tools', icon: Wrench, labelKey: 'nav.tools', testId: 'tools', activePaths: ['/tools', '/rankings'] },
  { to: '/profile', icon: User, labelKey: 'nav.profile', testId: 'profile' },
  { to: '/assistant', icon: Bot, labelKey: 'nav.assistant', testId: 'assistant' },
  { to: '/settings', icon: Settings, labelKey: 'nav.settings', testId: 'settings' },
  { to: '/profiles', icon: Search, labelKey: 'nav.search', testId: 'search' },
  { to: '/designer/competitions', icon: Trophy, labelKey: 'nav.competitions', testId: 'competitions' },
  { to: '/about', icon: Info, labelKey: 'nav.about', testId: 'about' },
]

const EXTRA_SECTION_ITEMS: NavItem[] = [
  { to: '/session', icon: Calendar, labelKey: 'nav.sessions', testId: 'session-detail' },
  { to: '/list', icon: Calendar, labelKey: 'nav.sessions', testId: 'session-list' },
  { to: '/calendar', icon: Calendar, labelKey: 'nav.sessions', testId: 'calendar' },
  { to: '/videos', icon: BookOpen, labelKey: 'nav.videos', testId: 'videos' },
  { to: '/athlete', icon: User, labelKey: 'nav.profile', testId: 'athlete' },
  { to: '/lift-profiles', icon: User, labelKey: 'nav.profile', testId: 'lift-profiles' },
  { to: '/roster', icon: User, labelKey: 'settings.tabs.roster', testId: 'roster' },
  { to: '/inbox', icon: Bot, labelKey: 'settings.tabs.inbox', testId: 'inbox' },
  { to: '/onboarding', icon: User, labelKey: 'nav.getStarted', testId: 'onboarding' },
  { to: '/login', icon: User, labelKey: 'nav.signIn', testId: 'login' },
]

const PROFILE_ROUTE = /^\/profiles\/([^/]+)\/?$/

function pathScore(item: NavItem, pathname: string): number {
  const paths = item.activePaths ?? [item.to]
  let score = -1
  for (const path of paths) {
    if (path === '/') {
      if (pathname === '/') score = Math.max(score, 0)
      continue
    }
    if (pathname === path || pathname.startsWith(`${path}/`)) score = Math.max(score, path.length)
  }
  return score
}

function decodeNickname(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function resolveActiveNavItem(
  items: NavItem[],
  pathname: string,
  ownNickname?: string | null,
): NavItem | null {
  const profileMatch = PROFILE_ROUTE.exec(pathname)
  if (profileMatch && ownNickname && ownNickname.trim()) {
    if (decodeNickname(profileMatch[1]).toLowerCase() === ownNickname.trim().toLowerCase()) {
      const profileItem = items.find((item) => item.to === '/profile')
      if (profileItem) return profileItem
    }
  }

  let best: { item: NavItem; score: number } | null = null
  for (const item of items) {
    const score = pathScore(item, pathname)
    if (score < 0) continue
    if (!best || score > best.score) best = { item, score }
  }
  return best?.item ?? null
}

export function sectionTitleKey(pathname: string, ownNickname?: string | null): string | null {
  const active = resolveActiveNavItem(DESKTOP_NAV_ITEMS, pathname, ownNickname)
  if (active) return active.labelKey
  return resolveActiveNavItem(EXTRA_SECTION_ITEMS, pathname)?.labelKey ?? null
}
