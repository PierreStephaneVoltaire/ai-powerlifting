import type { VideoLibraryItem } from '@powerlifting/types'
import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { Image } from 'expo-image'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { getMediaUrl } from '@/api/media'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SwipeToDeleteRow } from '@/ui/swipe-to-delete-row'
import { VideoPlayerModal } from '@/ui/video-player-modal'
import { VideoUploadView } from './video-upload-view'
import { deleteVideo, listVideos, resolveSessionMediaUrl } from './media-api'

export interface SessionMediaViewProps {
  sessionDate: string
  sessionId?: string
  athletePk?: string
  disabled?: boolean
  testID?: string
}

interface PlayerState {
  uri: string
  title: string
  subtitle: string | null
}

export function SessionMediaView({ sessionDate, sessionId, athletePk, disabled = false, testID = 'session-media-view' }: SessionMediaViewProps) {
  const colors = useThemeColors()
  const [videos, setVideos] = useState<VideoLibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [player, setPlayer] = useState<PlayerState | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      setVideos(await listVideos(sessionDate, sessionId))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [sessionDate, sessionId])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const confirmDelete = useCallback((item: VideoLibraryItem) => {
    Alert.alert(t('sessions.videoDeleteTitle'), t('sessions.videoDeleteMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteVideo(sessionDate, item.video.video_id, sessionId)
            await load()
          } catch {
            Alert.alert(t('sessions.videoDeleteFailed'))
          }
        },
      },
    ])
  }, [load, sessionId, sessionDate])

  const openVideo = useCallback(async (item: VideoLibraryItem) => {
    try {
      const resolved = await resolveSessionMediaUrl(item.video.s3_key)
      const uri = resolved.url || getMediaUrl(item.video.s3_key, item.athlete_pk ?? athletePk)
      if (!uri) throw new Error('missing url')
      setPlayer({
        uri,
        title: item.video.exercise_name || t('sessions.videos'),
        subtitle: [item.video.set_number != null ? `${t('sessions.videoSetNumber')} ${item.video.set_number}` : null, item.session_date]
          .filter(Boolean)
          .join(' · '),
      })
    } catch {
      Alert.alert(t('sessions.videoOpenFailed'))
    }
  }, [athletePk])

  return (
    <View style={styles.container} testID={testID}>
      <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.videos')}</Text>
      {loading ? (
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('common.loading')}</Text>
      ) : error ? (
        <Text style={{ color: colors.destructive, fontSize: 13 }}>{t('sessions.agendaError')}</Text>
      ) : videos.length === 0 ? (
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('sessions.videoEmpty')}</Text>
      ) : (
        <View style={styles.listContent}>
          {videos.map(item => {
            const thumbnail = item.video.thumbnail_status === 'ready' && item.video.thumbnail_s3_key
              ? getMediaUrl(item.video.thumbnail_s3_key, item.athlete_pk ?? athletePk)
              : null
            return (
              <SwipeToDeleteRow
                key={item.video.video_id}
                disabled={disabled}
                onRequestDelete={() => confirmDelete(item)}
                testID={`session-video-${item.video.video_id}`}
              >
                <Pressable
                  accessibilityRole="button"
                  testID={`session-video-open-${item.video.video_id}`}
                  onPress={() => { void openVideo(item) }}
                  style={({ pressed }) => [
                    styles.videoCard,
                    { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <View style={[styles.thumb, { backgroundColor: colors.bgElevated }]}>
                    {thumbnail ? <Image source={{ uri: thumbnail }} style={styles.thumbImage} contentFit="cover" /> : null}
                    <View style={styles.playBadge}>
                      <AppIcon ios="play.fill" android="play_arrow" size={16} color="#ffffff" />
                    </View>
                  </View>
                  <View style={styles.videoMain}>
                    <Text style={[styles.videoTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                      {item.video.exercise_name || t('sessions.videos')}
                    </Text>
                    <Text style={[styles.videoMeta, { color: colors.textSecondary }, tabularNums]}>
                      {[
                        item.video.set_number != null ? `${t('sessions.videoSetNumber')} ${item.video.set_number}` : null,
                        item.session_date,
                      ].filter(Boolean).join(' · ')}
                    </Text>
                    {item.video.notes ? (
                      <Text style={[styles.videoNotes, { color: colors.textMuted }]} numberOfLines={2}>
                        {item.video.notes}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              </SwipeToDeleteRow>
            )
          })}
        </View>
      )}
      <VideoUploadView
        sessionDate={sessionDate}
        sessionId={sessionId}
        disabled={disabled}
        onUploaded={() => { void load() }}
      />
      <VideoPlayerModal
        visible={player !== null}
        uri={player?.uri ?? null}
        title={player?.title}
        subtitle={player?.subtitle}
        onClose={() => setPlayer(null)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    padding: 16,
    gap: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  listContent: {
    gap: 8,
  },
  videoCard: {
    flexDirection: 'row',
    gap: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    alignItems: 'center',
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: {
    ...StyleSheet.absoluteFill,
  },
  playBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoMain: {
    flex: 1,
    gap: 2,
  },
  videoTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  videoMeta: {
    fontSize: 12,
  },
  videoNotes: {
    fontSize: 12,
  },
})
