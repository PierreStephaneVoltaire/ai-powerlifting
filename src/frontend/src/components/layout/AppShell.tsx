import { ReactNode, useEffect } from 'react'
import { AppShell as MantineAppShell } from '@mantine/core'
import { useLocation } from 'react-router'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import SettingsDrawer from './SettingsDrawer'
import AssistantChat from '@/components/assistant/AssistantChat'
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner'
import RestTimerManager from '@/components/sessions/RestTimerManager'
import { useAuth } from '@/auth/AuthProvider'
import { useUiStore } from '@/store/uiStore'

interface AppShellProps {
  children: ReactNode
}

export default function AppShell({ children }: AppShellProps) {
  const location = useLocation()
  const { user, readOnly, is_onboarded } = useAuth('program')
  const { drawerOpen, drawerType, closeDrawer } = useUiStore()
  const isLogin = location.pathname === '/login' || location.pathname === '/auth/callback'
  const hideChrome = location.pathname === '/onboarding' && !is_onboarded

  useEffect(() => {
    const handleViewportChange = () => {
      const visualViewport = window.visualViewport
      const viewportHeight = visualViewport?.height ?? window.innerHeight
      const viewportOffsetTop = visualViewport?.offsetTop ?? 0
      const bottomOverlap = Math.max(
        0,
        window.innerHeight - viewportHeight - viewportOffsetTop
      )

      document.documentElement.style.setProperty('--app-viewport-height', `${viewportHeight}px`)
      document.documentElement.style.setProperty('--app-browser-bottom-overlap', `${bottomOverlap}px`)
    }

    handleViewportChange()
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('orientationchange', handleViewportChange)
    window.visualViewport?.addEventListener('resize', handleViewportChange)
    window.visualViewport?.addEventListener('scroll', handleViewportChange)

    return () => {
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('orientationchange', handleViewportChange)
      window.visualViewport?.removeEventListener('resize', handleViewportChange)
      window.visualViewport?.removeEventListener('scroll', handleViewportChange)
    }
  }, [])

  return (
    <MantineAppShell
      header={{ height: 'var(--app-header-height, 60px)' }}
      navbar={{
        width: 200,
        breakpoint: 'md',
        collapsed: { desktop: hideChrome, mobile: true },
      }}
      footer={{
        height: 'calc(var(--app-footer-height, 68px) + env(safe-area-inset-bottom, 0px))',
        offset: false,
      }}
      padding={{ base: 'xs', sm: 'md' }}
      style={{ 
        minHeight: 'var(--app-viewport-height, 100dvh)',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-base)',
        color: 'var(--text-primary)',
      }}
    >
      <MantineAppShell.Header
        style={{
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <TopBar />
      </MantineAppShell.Header>

      {!hideChrome && (
        <MantineAppShell.Navbar
          style={{
            height: 'calc(var(--app-viewport-height, 100dvh) - var(--app-header-height, 60px))',
            maxHeight: 'calc(var(--app-viewport-height, 100dvh) - var(--app-header-height, 60px))',
            background: 'var(--bg-surface)',
            borderRight: '1px solid var(--border-subtle)',
          }}
        >
          <Sidebar />
        </MantineAppShell.Navbar>
      )}

      <MantineAppShell.Main
        data-login-page={isLogin || undefined}
        pb={
          hideChrome
            ? 24
            : {
                base: 'calc(188px + env(safe-area-inset-bottom, 0px) + var(--app-browser-bottom-overlap, 0px))',
                md: 140
              }
        }
        style={{ flex: 1 }}
      >
        <ReadOnlyBanner />
        {children}
      </MantineAppShell.Main>

      {!hideChrome && (
        <MantineAppShell.Footer
          hiddenFrom="md"
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            height: 'calc(var(--app-footer-height, 68px) + env(safe-area-inset-bottom, 0px))',
            paddingBottom: 'calc(8px + env(safe-area-inset-bottom, 0px))',
            backgroundColor: 'var(--bg-surface)',
            borderTop: '1px solid var(--border-subtle)',
            zIndex: 100
          }}
        >
          <Sidebar mobile />
        </MantineAppShell.Footer>
      )}

      <SettingsDrawer />
      {user && (
        <AssistantChat
          opened={drawerOpen && drawerType === 'assistant'}
          onClose={closeDrawer}
          scope="general"
          context={{}}
          readOnly={readOnly}
        />
      )}
      <RestTimerManager />
    </MantineAppShell>
  )
}
