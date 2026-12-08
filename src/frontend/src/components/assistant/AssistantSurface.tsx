import './assistant-theme.css'
import './assistant.css'
import { useColorScheme } from '@mantine/hooks'
import type { ReactNode } from 'react'
import { useSettingsStore } from '@/store/settingsStore'

export default function AssistantSurface({ className, children }: { className: string; children: ReactNode }) {
  const preference = useSettingsStore(state => state.theme)
  const system = useColorScheme()
  return <div className={`assistant-ui ${className}`} data-theme={preference === 'system' ? system : preference}>{children}</div>
}
