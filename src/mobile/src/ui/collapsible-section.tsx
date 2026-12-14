import type { ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { Collapsible, Host } from '@expo/ui'

export interface CollapsibleSectionProps {
  label: string
  isOpen: boolean
  onOpenChange: (isOpen: boolean) => void
  children: ReactNode
}

export function CollapsibleSection({ label, isOpen, onOpenChange, children }: CollapsibleSectionProps) {
  const colorScheme = useColorScheme()
  return (
    <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents style={{ width: '100%' }}>
      <Collapsible label={label} isOpen={isOpen} onOpenChange={onOpenChange}>
        {children}
      </Collapsible>
    </Host>
  )
}
