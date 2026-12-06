import type { ModifierConfig } from '@expo/ui/jetpack-compose/modifiers'

export function selectableModifier(_selected: boolean, _onToggle: () => void, _role: 'checkbox'): ModifierConfig | undefined {
  return undefined
}

export function weightModifier(_value: number): ModifierConfig | undefined {
  return undefined
}
