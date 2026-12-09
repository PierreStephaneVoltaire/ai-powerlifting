import { useRef, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable'
import { useThemeColors } from '@/theme/colors'
import { t } from '@/i18n/strings'
import { AppIcon } from './app-icon'

export interface SwipeToDeleteRowProps {
  disabled?: boolean
  onRequestDelete: () => void
  children: ReactNode
  testID?: string
}

export function SwipeToDeleteRow({ disabled = false, onRequestDelete, children, testID }: SwipeToDeleteRowProps) {
  const colors = useThemeColors()
  const swipeableRef = useRef<SwipeableMethods | null>(null)

  if (disabled) {
    return <View testID={testID}>{children}</View>
  }

  const triggerDelete = () => {
    swipeableRef.current?.close()
    onRequestDelete()
  }

  return (
    <ReanimatedSwipeable
      ref={swipeableRef}
      friction={2}
      rightThreshold={48}
      overshootRight={false}
      onSwipeableOpen={(direction) => {
        if (direction === 'right') triggerDelete()
      }}
      renderRightActions={() => (
        <View style={styles.actionWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.delete')}
            testID={testID ? `${testID}-swipe-delete` : undefined}
            onPress={triggerDelete}
            style={({ pressed }) => [
              styles.deleteAction,
              { backgroundColor: colors.destructive, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <AppIcon ios="trash" android="delete" size={18} color="#ffffff" />
            <Text style={styles.deleteText}>{t('common.delete')}</Text>
          </Pressable>
        </View>
      )}
    >
      <View testID={testID}>{children}</View>
    </ReanimatedSwipeable>
  )
}

const styles = StyleSheet.create({
  actionWrap: {
    justifyContent: 'center',
    paddingLeft: 8,
  },
  deleteAction: {
    width: 82,
    flex: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  deleteText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
})
