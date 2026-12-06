import { accessibilityAddTraits } from '@expo/ui/swift-ui/modifiers'

export function selectedTraits(selected: boolean) {
  return selected ? [accessibilityAddTraits(['isSelected'])] : undefined
}