import { useCallback, useEffect, useRef, useState } from 'react'
import { Stack, useFocusEffect } from 'expo-router'
import { Image } from 'expo-image'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { VideoLibraryItem, VideoSort } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { ToolbarMenu } from '@/ui/toolbar-actions'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { getMediaUrl } from '@/api/media'
import { getVideos, removeSessionVideo, resolveSessionMediaUrl } from './api'
import { SwipeToDeleteRow } from '@/ui/swipe-to-delete-row'
import { VideoPlayerModal } from '@/ui/video-player-modal'
import { VideoEditSheet } from './video-edit-sheet'
import { VideoUploadPanel } from './video-upload-panel'

const SORTS: { value: VideoSort; labelKey: 'videos.sort.newest' | 'videos.sort.oldest' | 'videos.sort.volume' | 'videos.sort.weight' }[] = [
  { value: 'newest', labelKey: 'videos.sort.newest' },
  { value: 'oldest', labelKey: 'videos.sort.oldest' },
  { value: 'volume', labelKey: 'videos.sort.volume' },
  { value: 'weight', labelKey: 'videos.sort.weight' },
]

function loadLabel(item: VideoLibraryItem): string | null {
  const kg = item.exercise_kg
  if (typeof kg === 'number' && kg > 0) return `${kg} kg × ${item.exercise_reps || '--'}`
  if (item.exercise_sets && item.exercise_reps) return `${item.exercise_sets} × ${item.exercise_reps}`
  return null
}

export interface VideosViewProps {
  testID?: string
}

export function VideosView({ testID = 'videos-view' }: VideosViewProps) {
  const colors = useThemeColors()
  const { readOnly, access } = useEntry()
  const [videos, setVideos] = useState<VideoLibraryItem[]>([])
  const [exercises, setExercises] = useState<string[]>([])
  const [exerciseFilter, setExerciseFilter] = useState<string | null>(null)
  const [sort, setSort] = useState<VideoSort>('newest')
  const [loading, setLoading] = useState(true)
  const [uploadRequest, setUploadRequest] = useState<'library' | 'camera' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [player, setPlayer] = useState<{ uri: string; title: string; subtitle: string } | null>(null)
  const [editing, setEditing] = useState<VideoLibraryItem | null>(null)
  const activeRef = useRef(false)

  const athletePk = access?.athlete_pk

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    activeRef.current = true
    try {
      const result = await getVideos({ exercise: exerciseFilter ?? undefined, sort })
      if (!activeRef.current) return
      setVideos(result.videos ?? [])
      setExercises(result.exercises ?? [])
    } catch (err) {
      if (activeRef.current) setError(err instanceof Error && err.message ? err.message : t('videos.loadFailed'))
    } finally {
      if (activeRef.current) {
        activeRef.current = false
        setLoading(false)
      }
    }
  }, [exerciseFilter, sort])

  useEffect(() => {
    activeRef.current = true
    void (async () => {
      setLoading(true)
      setError(null)
      try {
        const result = await getVideos({ exercise: exerciseFilter ?? undefined, sort })
        if (!activeRef.current) return
        setVideos(result.videos ?? [])
        setExercises(result.exercises ?? [])
      } catch (err) {
        if (activeRef.current) setError(err instanceof Error && err.message ? err.message : t('videos.loadFailed'))
      } finally {
        if (activeRef.current) {
          activeRef.current = false
          setLoading(false)
        }
      }
    })()
    return () => { activeRef.current = false }
  }, [exerciseFilter, sort])

  useFocusEffect(
    useCallback(() => {
      void load()
      return undefined
    }, [load]),
  )

  const openVideo = useCallback(async (item: VideoLibraryItem) => {
    try {
      const resolved = await resolveSessionMediaUrl(item.video.s3_key)
      const uri = resolved.url || getMediaUrl(item.video.s3_key, item.athlete_pk ?? athletePk ?? undefined)
      if (!uri) throw new Error('missing url')
      setPlayer({
        uri,
        title: item.video.exercise_name || t('videos.title'),
        subtitle: [item.session_date, item.day, `W${item.week_number}`].filter(Boolean).join(' · '),
      })
    } catch {
      Alert.alert(t('sessions.videoOpenFailed'))
    }
  }, [athletePk])

  const confirmDelete = useCallback((item: VideoLibraryItem) => {
    Alert.alert(t('videos.deleteTitle'), t('videos.deleteMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await removeSessionVideo(item.session_date, item.video.video_id, item.session_id)
            await load()
          } catch {
            Alert.alert(t('videos.deleteFailed'))
          }
        },
      },
    ])
  }, [load])

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.Toolbar placement="right">
        {!readOnly ? (
          <ToolbarMenu
            icon="plus"
            androidIcon="add"
            label={t('videos.addVideo')}
            items={[
              { id: 'library', title: t('sessions.videoUpload'), icon: 'square.and.arrow.up', androidIcon: 'upload' },
              { id: 'camera', title: t('sessions.videoRecord'), icon: 'video', androidIcon: 'videocam' },
            ]}
            onSelect={id => setUploadRequest(id === 'camera' ? 'camera' : 'library')}
          />
        ) : null}
      </Stack.Toolbar>
      <View style={styles.toolbar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolbarRow}>
          {SORTS.map(option => {
            const active = sort === option.value
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`videos-sort-${option.value}`}
                onPress={() => setSort(option.value)}
                style={({ pressed }) => [
                  styles.sortChip,
                  { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  {t(option.labelKey)}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
        {exercises.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolbarRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: exerciseFilter === null }}
              testID="videos-filter-all"
              onPress={() => setExerciseFilter(null)}
              style={({ pressed }) => [
                styles.filterChip,
                { backgroundColor: exerciseFilter === null ? colors.accentBlueDim : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={{ color: exerciseFilter === null ? colors.accent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                {t('videos.allExercises')}
              </Text>
            </Pressable>
            {exercises.map(name => {
              const active = exerciseFilter === name
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  testID={`videos-filter-${name}`}
                  onPress={() => setExerciseFilter(active ? null : name)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    { backgroundColor: active ? colors.accentBlueDim : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 12, fontWeight: '600' }} numberOfLines={1}>
                    {name}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} refreshControl={undefined} contentInsetAdjustmentBehavior="automatic">
        {loading ? (
          <View style={styles.center} testID="videos-loading">
            <ActivityIndicator color={colors.accent} />
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('common.loading')}</Text>
          </View>
        ) : null}
        {error ? (
          <View style={[styles.banner, { borderColor: colors.destructive }]} testID="videos-error">
            <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              testID="videos-retry"
              onPress={() => { void load() }}
              style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>{t('common.retry')}</Text>
            </Pressable>
          </View>
        ) : null}
        {!loading && !error && videos.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]} testID="videos-empty">
            <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>{t('videos.empty')}</Text>
          </View>
        ) : null}
        {videos.map(item => {
          const thumbnail = item.video.thumbnail_status === 'ready' && item.video.thumbnail_s3_key
            ? getMediaUrl(item.video.thumbnail_s3_key, item.athlete_pk ?? athletePk ?? undefined)
            : null
          const load = loadLabel(item)
          return (
            <SwipeToDeleteRow
              key={item.video.video_id}
              disabled={readOnly}
              onRequestDelete={() => confirmDelete(item)}
              testID={`video-row-${item.video.video_id}`}
            >
            <View
              style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
              testID={`video-card-${item.video.video_id}`}
            >
              <Pressable
                accessibilityRole="button"
                testID={`video-open-${item.video.video_id}`}
                onPress={() => { void openVideo(item) }}
                style={styles.cardMain}
              >
                <View style={[styles.thumb, { backgroundColor: colors.bgElevated }]}>
                  {thumbnail ? (
                    <Image source={{ uri: thumbnail }} style={styles.thumbImage} contentFit="cover" />
                  ) : (
                    <Text style={{ color: colors.textMuted, fontSize: 11 }}>{t('videos.processing')}</Text>
                  )}
                </View>
                <View style={styles.cardBody}>
                  <Text style={[styles.exercise, { color: colors.textPrimary }]} numberOfLines={1}>
                    {item.video.exercise_name || t('videos.title')}
                  </Text>
                  {load ? (
                    <Text style={[styles.load, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>{load}</Text>
                  ) : null}
                  {item.video.notes ? (
                    <Text style={[styles.notes, { color: colors.textMuted }]} numberOfLines={2}>{item.video.notes}</Text>
                  ) : null}
                  <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                    {[item.session_date, item.day, `W${item.week_number}`, item.phase_name].filter(Boolean).join(' · ')}
                  </Text>
                  {item.video.set_number != null ? (
                    <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>
                      {`${t('sessions.videoSetNumber')} ${item.video.set_number}`}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
              {!readOnly ? (
                <Pressable
                  accessibilityRole="button"
                  testID={`video-edit-${item.video.video_id}`}
                  onPress={() => setEditing(item)}
                  style={({ pressed }) => [styles.editLink, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('common.edit')}</Text>
                </Pressable>
              ) : null}
            </View>
            </SwipeToDeleteRow>
          )
        })}

        {!readOnly ? (
          <VideoUploadPanel
            hideActions
            request={uploadRequest}
            onRequestHandled={() => setUploadRequest(null)}
            onUploaded={() => { void load() }}
          />
        ) : null}
      </ScrollView>

      <VideoPlayerModal
        visible={player !== null}
        uri={player?.uri ?? null}
        title={player?.title}
        subtitle={player?.subtitle}
        onClose={() => setPlayer(null)}
      />
      <VideoEditSheet
        item={editing}
        onClose={() => setEditing(null)}
        onSaved={() => { void load() }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
    gap: 10,
  },
  toolbar: {
    gap: 8,
  },
  toolbarRow: {
    gap: 8,
    paddingRight: 16,
  },
  sortChip: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  filterChip: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    maxWidth: 180,
  },
  content: {
    gap: 10,
    paddingBottom: 24,
  },
  center: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  banner: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  retryButton: {
    minHeight: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  cardMain: {
    flexDirection: 'row',
    gap: 12,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: {
    width: 72,
    height: 72,
  },
  cardBody: {
    flex: 1,
    gap: 2,
  },
  exercise: {
    fontSize: 14,
    fontWeight: '600',
  },
  load: {
    fontSize: 12,
  },
  notes: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  meta: {
    fontSize: 11,
  },
  editLink: {
    alignSelf: 'flex-end',
    paddingVertical: 4,
  },
  cardButton: {
    flex: 1,
    minHeight: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
