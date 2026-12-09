import { useEffect } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useThemeColors } from '@/theme/colors'
import { t } from '@/i18n/strings'
import { AppIcon } from './app-icon'

export interface VideoPlayerModalProps {
  visible: boolean
  uri: string | null
  title?: string
  subtitle?: string | null
  onClose: () => void
}

function ActiveVideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false
    instance.play()
  })

  useEffect(() => () => {
    try {
      player.pause()
    } catch {
      void 0
    }
  }, [player])

  return (
    <VideoView
      player={player}
      style={styles.video}
      contentFit="contain"
      nativeControls
      fullscreenOptions={{ enable: true }}
      allowsPictureInPicture
    />
  )
}

export function VideoPlayerModal({ visible, uri, title, subtitle, onClose }: VideoPlayerModalProps) {
  const colors = useThemeColors()
  return (
    <Modal
      visible={visible && Boolean(uri)}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={[styles.container, { backgroundColor: '#000000' }]} testID="video-player-modal">
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            {title ? (
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
            ) : null}
            {subtitle ? (
              <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            testID="video-player-close"
            onPress={onClose}
            style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="xmark" android="close" size={20} color="#ffffff" />
          </Pressable>
        </View>
        <View style={styles.playerWrap}>
          {visible && uri ? <ActiveVideoPlayer uri={uri} /> : null}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 52,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  video: {
    width: '100%',
    height: '100%',
  },
})
