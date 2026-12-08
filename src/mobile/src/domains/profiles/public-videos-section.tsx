import type { VideoLibraryItem, VideoSort } from '@powerlifting/types'
import { Image } from 'expo-image'
import { useCallback, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getMediaUrl } from '@/api/media'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { VideoPlayerModal } from '@/ui/video-player-modal'

type LiftFilter = 'all' | 'squat' | 'bench' | 'deadlift' | 'other'

const PAGE_SIZE = 12

const LIFT_FILTERS: { value: LiftFilter; labelKey: StringKey }[] = [
  { value: 'all', labelKey: 'publicProfile.all' },
  { value: 'squat', labelKey: 'publicProfile.squat' },
  { value: 'bench', labelKey: 'publicProfile.bench' },
  { value: 'deadlift', labelKey: 'publicProfile.deadlift' },
  { value: 'other', labelKey: 'publicProfile.other' },
]

const VIDEO_SORTS: { value: VideoSort; labelKey: StringKey }[] = [
  { value: 'newest', labelKey: 'videos.sort.newest' },
  { value: 'oldest', labelKey: 'videos.sort.oldest' },
  { value: 'weight', labelKey: 'videos.sort.weight' },
  { value: 'volume', labelKey: 'videos.sort.volume' },
]

function matchesLiftFilter(item: VideoLibraryItem, filter: LiftFilter): boolean {
  if (filter === 'all') return true
  const name = (item.video.exercise_name || '').toLowerCase()
  if (filter === 'other') {
    return !name.includes('squat') && !name.includes('bench') && !name.includes('deadlift')
  }
  return name.includes(filter)
}

function videoTimestamp(item: VideoLibraryItem): number {
  const raw = item.session_date || item.video.uploaded_at || ''
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : 0
}

function parseReps(reps: string | number | undefined): number {
  if (typeof reps === 'number') return Number.isFinite(reps) ? reps : 0
  if (!reps) return 0
  const match = /\d+/.exec(reps)
  return match ? Number(match[0]) : 0
}

function videoWeight(item: VideoLibraryItem): number {
  return typeof item.exercise_kg === 'number' && Number.isFinite(item.exercise_kg) ? item.exercise_kg : 0
}

function videoVolume(item: VideoLibraryItem): number {
  const kg = videoWeight(item)
  if (kg <= 0) return 0
  const sets = typeof item.exercise_sets === 'number' && item.exercise_sets > 0 ? item.exercise_sets : 1
  const reps = Math.max(1, parseReps(item.exercise_reps))
  return kg * sets * reps
}

function sortVideoItems(items: VideoLibraryItem[], sort: VideoSort): VideoLibraryItem[] {
  const copy = [...items]
  if (sort === 'oldest') {
    return copy.sort((a, b) => videoTimestamp(a) - videoTimestamp(b))
  }
  if (sort === 'weight') {
    return copy.sort((a, b) => videoWeight(b) - videoWeight(a) || videoTimestamp(b) - videoTimestamp(a))
  }
  if (sort === 'volume') {
    return copy.sort((a, b) => videoVolume(b) - videoVolume(a) || videoTimestamp(b) - videoTimestamp(a))
  }
  return copy.sort((a, b) => videoTimestamp(b) - videoTimestamp(a))
}

function loadLabel(item: VideoLibraryItem): string | null {
  const kg = item.exercise_kg
  if (typeof kg === 'number' && kg > 0) {
    return item.exercise_reps ? `${kg} kg × ${item.exercise_reps}` : `${kg} kg`
  }
  if (item.exercise_sets && item.exercise_reps) return `${item.exercise_sets} × ${item.exercise_reps}`
  return null
}

export interface PublicVideosSectionProps {
  videos: VideoLibraryItem[]
  athletePk: string
}

export function PublicVideosSection({ videos, athletePk }: PublicVideosSectionProps) {
  const colors = useThemeColors()
  const [filter, setFilter] = useState<LiftFilter>('all')
  const [sort, setSort] = useState<VideoSort>('newest')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [player, setPlayer] = useState<{ uri: string; title: string; subtitle: string } | null>(null)

  const filtered = useMemo(() => {
    const matched = videos.filter(item => matchesLiftFilter(item, filter))
    return sortVideoItems(matched, sort)
  }, [videos, filter, sort])

  const shown = useMemo(() => filtered.slice(0, visible), [filtered, visible])

  const openVideo = useCallback(async (item: VideoLibraryItem) => {
    const owner = item.athlete_pk || athletePk
    const url = getMediaUrl(item.video.s3_key, owner)
    if (!url) {
      Alert.alert(t('sessions.videoOpenFailed'))
      return
    }
    setPlayer({
      uri: url,
      title: item.video.exercise_name || t('publicProfile.liftVideos'),
      subtitle: [item.session_date, item.day].filter(Boolean).join(' · '),
    })
  }, [athletePk])

  const countLabel =
    filtered.length === 1
      ? t('publicProfile.videoCountOne')
      : t('publicProfile.videoCount', { count: filtered.length })

  return (
    <View
      testID='public-profile-videos'
      style={[
        styles.sectionCard,
        {
          backgroundColor: colors.bgSurface,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleGroup}>
          <AppIcon ios='film' android='movie' size={17} color={colors.accent} />
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {t('publicProfile.liftVideos')}
          </Text>
        </View>
        <Text style={[{ color: colors.textSecondary, fontSize: 12 }, tabularNums]}>{countLabel}</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {LIFT_FILTERS.map(option => {
          const active = filter === option.value
          return (
            <Pressable
              key={option.value}
              accessibilityRole='button'
              accessibilityState={{ selected: active }}
              testID={`public-video-filter-${option.value}`}
              onPress={() => {
                setFilter(option.value)
                setVisible(PAGE_SIZE)
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: active ? colors.accent : colors.bgElevated,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.onAccent : colors.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}
              >
                {t(option.labelKey)}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {VIDEO_SORTS.map(option => {
          const active = sort === option.value
          return (
            <Pressable
              key={option.value}
              accessibilityRole='button'
              accessibilityState={{ selected: active }}
              testID={`public-video-sort-${option.value}`}
              onPress={() => {
                setSort(option.value)
                setVisible(PAGE_SIZE)
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: active ? colors.accentBlueDim : colors.bgElevated,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.accent : colors.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}
              >
                {t(option.labelKey)}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>

      {shown.length === 0 ? (
        <View style={[styles.emptyBox, { backgroundColor: colors.bgElevated }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center' }}>
            {t('publicProfile.noMatchingVideos')}
          </Text>
        </View>
      ) : (
        <View style={styles.videoList}>
          {shown.map(item => {
            const owner = item.athlete_pk || athletePk
            const thumbnail =
              item.video.thumbnail_status === 'ready' && item.video.thumbnail_s3_key
                ? getMediaUrl(item.video.thumbnail_s3_key, owner)
                : null
            const load = loadLabel(item)
            const meta = [
              item.session_date,
              item.day,
              `W${item.week_number}`,
              item.phase_name,
            ]
              .filter(Boolean)
              .join(' · ')

            return (
              <Pressable
                key={item.video.video_id}
                accessibilityRole='button'
                testID={`public-video-card-${item.video.video_id}`}
                onPress={() => void openVideo(item)}
                style={({ pressed }) => [
                  styles.videoCard,
                  {
                    backgroundColor: colors.bgElevated,
                    borderColor: colors.borderSubtle,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <View style={[styles.thumbWrap, { backgroundColor: colors.bgBase }]}>
                  {thumbnail ? (
                    <Image source={{ uri: thumbnail }} style={styles.thumbImage} contentFit='cover' />
                  ) : (
                    <AppIcon ios='video.fill' android='videocam' size={22} color={colors.textMuted} />
                  )}
                  <View style={styles.playOverlay}>
                    <View style={styles.playBadge}>
                      <AppIcon ios='play.fill' android='play_arrow' size={14} color='#ffffff' />
                    </View>
                  </View>
                </View>

                <View style={styles.cardBody}>
                  <Text numberOfLines={1} style={[styles.exerciseName, { color: colors.textPrimary }]}>
                    {item.video.exercise_name || t('publicProfile.exercise')}
                  </Text>
                  <View style={styles.badgeLine}>
                    {item.video.set_number != null ? (
                      <View style={[styles.setPill, { backgroundColor: colors.accentBlueDim }]}>
                        <Text style={[{ color: colors.accent, fontSize: 11, fontWeight: '700' }, tabularNums]}>
                          {`${t('sessions.videoSetNumber')} ${item.video.set_number}`}
                        </Text>
                      </View>
                    ) : null}
                    {load ? (
                      <Text numberOfLines={1} style={[{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }, tabularNums]}>
                        {load}
                      </Text>
                    ) : null}
                  </View>
                  {item.video.notes ? (
                    <Text numberOfLines={2} style={{ color: colors.textSecondary, fontSize: 12 }}>
                      {item.video.notes}
                    </Text>
                  ) : null}
                  <Text numberOfLines={1} style={[{ color: colors.textMuted, fontSize: 11 }, tabularNums]}>
                    {meta}
                  </Text>
                </View>

                <AppIcon ios='chevron.right' android='chevron_right' size={13} color={colors.textMuted} />
              </Pressable>
            )
          })}
        </View>
      )}

      {visible < filtered.length ? (
        <Pressable
          accessibilityRole='button'
          testID='public-videos-show-more'
          onPress={() => setVisible(current => current + PAGE_SIZE)}
          style={({ pressed }) => [
            styles.showMore,
            { backgroundColor: colors.bgElevated, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>
            {`${t('common.showMore')} (${filtered.length - visible})`}
          </Text>
        </Pressable>
      ) : null}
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
  sectionCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  chipRow: {
    gap: 8,
    paddingRight: 8,
  },
  chip: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyBox: {
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
  },
  videoList: {
    gap: 10,
  },
  videoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbWrap: {
    width: 96,
    height: 72,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: {
    width: 96,
    height: 72,
  },
  playOverlay: {
    position: 'absolute',
    inset: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  exerciseName: {
    fontSize: 14,
    fontWeight: '600',
  },
  badgeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  setPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  showMore: {
    minHeight: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
