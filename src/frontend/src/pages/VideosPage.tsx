import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router'
import { Calendar, Film } from 'lucide-react'
import { Select, Loader, Pagination, Paper, Stack, Text, Group, Button, Center, Box } from '@mantine/core'
import { useProgramStore } from '@/store/programStore'
import * as api from '@/api/client'
import VideoCard from '@/components/videos/VideoCard'
import VideoPlayerModal from '@/components/videos/VideoPlayerModal'
import { VIDEO_SORTS, type VideoSort } from '@/utils/videoSort'
import { useVideoModalFromUrl } from '@/utils/useVideoModalFromUrl'
import type { VideoLibraryItem } from '@powerlifting/types'

const VIDEOS_PAGE_SIZE = 24

export default function VideosPage() {
  const [videos, setVideos] = useState<VideoLibraryItem[]>([])
  const [exercises, setExercises] = useState<string[]>([])
  const [exerciseFilter, setExerciseFilter] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState<VideoSort>('newest')
  const [isLoading, setIsLoading] = useState(true)
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [exerciseFilter, sortOrder])

  const totalPages = Math.max(1, Math.ceil(videos.length / VIDEOS_PAGE_SIZE))
  const pagedVideos = videos.slice((page - 1) * VIDEOS_PAGE_SIZE, page * VIDEOS_PAGE_SIZE)

  const { selectedVideo, openVideo, closeVideo } = useVideoModalFromUrl(videos, !isLoading)

  const loadVideos = useCallback(async () => {
    setIsLoading(true)
    try {
      const result = await api.getVideos(exerciseFilter || undefined, sortOrder)
      setVideos(result.videos)
      setExercises(result.exercises)
    } catch (err) {
      console.error('Failed to load videos:', err)
    } finally {
      setIsLoading(false)
    }
  }, [exerciseFilter, sortOrder])

  useEffect(() => {
    loadVideos()
  }, [loadVideos])

  return (
    <Stack gap="md">
      <div className="if-page-header">
        <Stack gap={2}>
          <Group gap="xs">
            <Film size={22} />
            <Text component="h1" className="if-page-title">Videos</Text>
            {videos.length > 0 && (
              <Text size="sm" c="var(--text-secondary)">({videos.length})</Text>
            )}
          </Group>
          <Text className="if-page-subtitle">Review lift videos uploaded from sessions.</Text>
        </Stack>
        {exercises.length > 0 && (
          <Group gap="xs" className="if-toolbar" wrap="wrap" justify="flex-end">
            <Select
              value={exerciseFilter}
              onChange={setExerciseFilter}
              data={[
                { value: '', label: 'All exercises' },
                ...exercises.map((name) => ({ value: name, label: name })),
              ]}
              clearable={false}
              w={220}
              size="sm"
            />
            <div className="if-tab-group" role="group" aria-label="Sort videos" data-testid="videos-page-sort">
              {VIDEO_SORTS.map((sort) => (
                <button
                  key={sort.value}
                  type="button"
                  className="if-tab-button"
                  data-active={sortOrder === sort.value}
                  onClick={() => setSortOrder(sort.value)}
                >
                  {sort.label}
                </button>
              ))}
            </div>
          </Group>
        )}
      </div>

      {isLoading && (
        <Center py={80}>
          <Loader size="sm" />
        </Center>
      )}

      {!isLoading && videos.length === 0 && (
        <Center py={80}>
          <Paper withBorder p="xl" radius="md" className="if-card">
            <Stack align="center" gap="xs">
              <Film size={42} color="var(--text-muted)" />
              <Text fw={500} c="var(--text-secondary)">No videos uploaded yet</Text>
              <Button component={Link} to="/sessions" variant="light" leftSection={<Calendar size={14} />}>
                Go to Sessions
              </Button>
            </Stack>
          </Paper>
        </Center>
      )}

      {!isLoading && videos.length > 0 && (
        <Box className="if-video-grid">
          {pagedVideos.map((item) => (
            <VideoCard
              key={item.video.video_id}
              item={item}
              onClick={() => openVideo(item.video.video_id)}
            />
          ))}
        </Box>
      )}

      {!isLoading && totalPages > 1 && (
        <Group justify="center" mt="sm">
          <Pagination total={totalPages} value={page} onChange={setPage} size="sm" data-testid="videos-pagination" />
        </Group>
      )}

      <VideoPlayerModal
        item={selectedVideo}
        onClose={closeVideo}
        onDeleted={loadVideos}
      />
    </Stack>
  )
}
