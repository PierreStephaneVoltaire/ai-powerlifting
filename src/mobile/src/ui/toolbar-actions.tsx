import { Stack } from 'expo-router'
import { MenuView } from '@expo/ui/community/menu'
import { Platform, Pressable, StyleSheet, Text } from 'react-native'
import type { AndroidSymbol, SFSymbol } from 'expo-symbols'
import { useThemeColors } from '@/theme/colors'
import { AppIcon } from './app-icon'

export interface ToolbarButtonProps {
  icon: SFSymbol
  androidIcon: AndroidSymbol
  label: string
  onPress: () => void
  disabled?: boolean
  hidden?: boolean
  filled?: boolean
  active?: boolean
}

export function ToolbarButton({
  icon,
  androidIcon,
  label,
  onPress,
  disabled = false,
  hidden = false,
  filled = false,
  active = false,
}: ToolbarButtonProps) {
  const colors = useThemeColors()
  if (hidden) return null
  if (Platform.OS !== 'android') {
    return (
      <Stack.Toolbar.Button
        icon={icon}
        accessibilityLabel={label}
        disabled={disabled}
        hidden={hidden}
        variant={filled ? 'done' : 'plain'}
        tintColor={active ? colors.accent : undefined}
        onPress={onPress}
      />
    )
  }
  if (filled) {
    return (
      <Stack.Toolbar.View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onPress}
          style={({ pressed }) => [
            styles.filled,
            { backgroundColor: colors.accent, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
          ]}
        >
          <AppIcon ios={icon} android={androidIcon} size={15} color={colors.onAccent} />
          <Text style={[styles.filledText, { color: colors.onAccent }]} numberOfLines={1}>
            {label}
          </Text>
        </Pressable>
      </Stack.Toolbar.View>
    )
  }
  return (
    <Stack.Toolbar.View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={onPress}
        style={({ pressed }) => [styles.icon, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
      >
        <AppIcon
          ios={icon}
          android={androidIcon}
          size={22}
          color={active ? colors.accent : colors.accent}
        />
      </Pressable>
    </Stack.Toolbar.View>
  )
}

export interface ToolbarMenuItem {
  id: string
  title: string
  icon: SFSymbol
  androidIcon: AndroidSymbol
  destructive?: boolean
  disabled?: boolean
  hidden?: boolean
}

export interface ToolbarMenuProps {
  icon: SFSymbol
  androidIcon: AndroidSymbol
  label: string
  items: ToolbarMenuItem[]
  onSelect: (id: string) => void
  disabled?: boolean
  hidden?: boolean
}

export function ToolbarMenu({ icon, androidIcon, label, items, onSelect, disabled = false, hidden = false }: ToolbarMenuProps) {
  const colors = useThemeColors()
  const visible = items.filter(item => !item.hidden)
  if (hidden || visible.length === 0) return null
  if (Platform.OS !== 'android') {
    return (
      <Stack.Toolbar.Menu icon={icon} accessibilityLabel={label} disabled={disabled}>
        {visible.map(item => (
          <Stack.Toolbar.MenuAction
            key={item.id}
            icon={item.icon}
            destructive={item.destructive}
            disabled={item.disabled}
            onPress={() => onSelect(item.id)}
          >
            {item.title}
          </Stack.Toolbar.MenuAction>
        ))}
      </Stack.Toolbar.Menu>
    )
  }
  return (
    <Stack.Toolbar.View>
      <MenuView
        actions={visible.map(item => ({
          id: item.id,
          title: item.title,
          attributes: { destructive: item.destructive, disabled: item.disabled },
        }))}
        onPressAction={event => onSelect(event.nativeEvent.event)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled }}
          disabled={disabled}
          hitSlop={8}
          style={({ pressed }) => [styles.icon, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
        >
          <AppIcon ios={icon} android={androidIcon} size={22} color={colors.accent} />
        </Pressable>
      </MenuView>
    </Stack.Toolbar.View>
  )
}

const styles = StyleSheet.create({
  icon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filled: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 36,
    minWidth: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  filledText: {
    fontSize: 14,
    fontWeight: '700',
  },
})
