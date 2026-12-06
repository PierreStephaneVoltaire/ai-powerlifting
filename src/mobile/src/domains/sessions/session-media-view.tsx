import type { VideoLibraryItem } from '@powerlifting/types'
import { useCallback, useMemo, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { VideoUploadView } from './video-upload-view'
import { deleteVideo, listVideos, sessionMediaUrl } from './media-api'

export interface SessionMediaViewProps {
  sessionDate: string
  sessionId?: string
  disabled?: boolean
  testID?: string
}

export function SessionMediaView({ sessionDate, sessionId, disabled = false, testID = 'session-media-view' }: SessionMediaViewProps) {
  const colors = useThemeColors()
  const { selectedAthlete } = useEntry()
  const [videos, setVideos] = useState<VideoLibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const result = await listVideos(sessionDate)
      setVideos(result)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [sessionDate])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const athletePk = useMemo(() => selectedAthlete ?? undefined, [selectedAthlete])

  const confirmDelete = useCallback((item: VideoLibraryItem) => {
    Alert.alert(t('sessions.videoDeleteTitle'), t('sessions.videoDeleteMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: async () => {
          setDeletingId(item.video.video_id)
          try {
            await deleteVideo(sessionDate, item.video.video_id, sessionId)
            await load()
          } catch {
            Alert.alert(t('sessions.videoDeleteFailed'))
          } finally {
            setDeletingId(null)
          }
        },
      },
    ])
  }, [load, sessionId, sessionDate])

  const openVideo = useCallback((item: VideoLibraryItem) => {
    const url = sessionMediaUrl(item.video.s3_key, athletePk)
    if (!url) return
    void Linking.openURL(url)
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
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {videos.map(item => (
            <View
              key={item.video.video_id}
              style={[styles.videoCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
            >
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
              <View style={styles.videoActions}>
                <Pressable
                  accessibilityRole="button"
                  testID={`session-video-open-${item.video.video_id}`}
                  onPress={() => { openVideo(item) }}
                  style={({ pressed }) => [
                    styles.videoButton,
                    { backgroundColor: colors.accentBlueDim, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('sessions.videoOpen')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID={`session-video-delete-${item.video.video_id}`}
                  disabled={disabled || deletingId === item.video.video_id}
                  onPress={() => { confirmDelete(item) }}
                  style={({ pressed }) => [
                    styles.videoButton,
                    {
                      backgroundColor: colors.bgElevated,
                      opacity: disabled || deletingId === item.video.video_id ? 0.5 : pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={{ color: colors.destructive, fontSize: 12, fontWeight: '700' }}>{t('common.delete')}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      )}
      <VideoUploadView
        sessionDate={sessionDate}
        sessionId={sessionId}
        disabled={disabled}
        onUploaded={() => { void load() }}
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
  list: {
    maxHeight: 320,
  },
  listContent: {
    gap: 8,
  },
  videoCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  videoMain: {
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
  videoActions: {
    flexDirection: 'row',
    gap: 8,
  },
  videoButton: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
})
