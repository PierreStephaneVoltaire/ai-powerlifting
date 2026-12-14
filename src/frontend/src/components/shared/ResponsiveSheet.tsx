import { ReactNode } from 'react'
import { Drawer, Modal } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'

interface ResponsiveSheetProps {
  opened: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  size?: string
  testId?: string
}

export default function ResponsiveSheet({
  opened,
  onClose,
  title,
  children,
  size = 'xl',
  testId,
}: ResponsiveSheetProps) {
  const isPhone = useMediaQuery('(max-width: 639px)')

  if (isPhone) {
    return (
      <Drawer
        opened={opened}
        onClose={onClose}
        title={title}
        position="bottom"
        size="85%"
        data-testid={testId}
        styles={{ body: { paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' } }}
      >
        {children}
      </Drawer>
    )
  }

  return (
    <Modal opened={opened} onClose={onClose} title={title} size={size} centered data-testid={testId}>
      {children}
    </Modal>
  )
}
