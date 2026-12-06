import { type ModifierConfig, selectable, weight } from '@expo/ui/jetpack-compose/modifiers'

export function selectableModifier(selected: boolean, onToggle: () => void, role: 'checkbox'): ModifierConfig | undefined {
  return selectable(selected, onToggle, role)
}

export function weightModifier(value: number): ModifierConfig | undefined {
  return weight(value)
}
