import { useCallback, useEffect, useRef, useState } from 'react'
import { launchCameraAsync, launchImageLibraryAsync, MediaTypeOptions, requestCameraPermissionsAsync, requestMediaLibraryPermissionsAsync } from 'expo-image-picker'
import { File } from 'expo-file-system'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { MAX_VIDEO_BYTES, isUploadCancelledError, isValidVideoType, uploadVideo } from './upload'

const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
}

interface PendingUpload {
  fileUri: string
  filename: string
  mimeType: string
  size: number
}

function mimeTypeFromFilename(filename: string): string {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_MIME_BY_EXTENSION[extension] ?? ''
}

function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export interface VideoUploadPanelProps {
  onUploaded: () => void
  testID?: string
  request?: 'library' | 'camera' | null
  onRequestHandled?: () => void
  hideActions?: boolean
}

export function VideoUploadPanel({ onUploaded, testID = 'video-upload-panel', request = null, onRequestHandled, hideActions = false }: VideoUploadPanelProps) {
  const colors = useThemeColors()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingUpload | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const activeRef = useRef(false)

  const run = useCallback(async (upload: PendingUpload) => {
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setProgress(0)
    setError(null)
    try {
      await uploadVideo({
        sessionDate: todayIso(),
        fileUri: upload.fileUri,
        filename: upload.filename,
        mimeType: upload.mimeType,
        size: upload.size,
        signal: controller.signal,
        onProgress: percent => { if (!controller.signal.aborted) setProgress(percent) },
      })
      setPending(null)
      onUploaded()
    } catch (err) {
      if (isUploadCancelledError(err)) {
        setError(t('videos.uploadCancelled'))
      } else {
        setPending(upload)
        setError(t('videos.uploadFailedRetry'))
      }
    } finally {
      abortRef.current = null
      setBusy(false)
      setProgress(null)
    }
  }, [onUploaded])

  const pickAndUpload = useCallback(async (source: 'library' | 'camera') => {
    if (busy || activeRef.current) return
    activeRef.current = true
    setError(null)
    try {
      const permission = source === 'camera'
        ? await requestCameraPermissionsAsync()
        : await requestMediaLibraryPermissionsAsync()
      if (!permission.granted) {
        setError(t('sessions.videoPermissionDenied'))
        return
      }
      const result = source === 'camera'
        ? await launchCameraAsync({ mediaTypes: MediaTypeOptions.Videos, quality: 1 })
        : await launchImageLibraryAsync({ mediaTypes: MediaTypeOptions.Videos, quality: 1 })
      if (result.canceled || !result.assets || result.assets.length === 0) return
      const asset = result.assets[0]
      const uri = asset.uri
      if (!uri) {
        setError(t('sessions.videoChooseFailed'))
        return
      }
      const filename = asset.fileName ?? `session-video-${Date.now()}.mp4`
      const mimeType = asset.mimeType ?? mimeTypeFromFilename(filename)
      const size = asset.fileSize ?? new File(uri).size
      if (!isValidVideoType(mimeType)) {
        setError(t('sessions.videoUnsupportedType'))
        return
      }
      if (size <= 0 || size > MAX_VIDEO_BYTES) {
        setError(t('sessions.videoTooLarge'))
        return
      }
      const upload: PendingUpload = { fileUri: uri, filename, mimeType, size }
      setPending(upload)
      await run(upload)
    } catch {
      setError(t('sessions.videoChooseFailed'))
    } finally {
      activeRef.current = false
    }
  }, [busy, run])

  const cancel = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  useEffect(() => {
    if (!request) return
    onRequestHandled?.()
    const timer = setTimeout(() => { void pickAndUpload(request) }, 0)
    return () => clearTimeout(timer)
  }, [request, onRequestHandled, pickAndUpload])

  return (
    <View style={styles.container} testID={testID}>
      {hideActions ? null : (
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          testID={`${testID}-upload`}
          disabled={busy}
          onPress={() => { void pickAndUpload('library') }}
          style={({ pressed }) => [
            styles.pickButton,
            { backgroundColor: colors.accent, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('sessions.videoUpload')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID={`${testID}-record`}
          disabled={busy}
          onPress={() => { void pickAndUpload('camera') }}
          style={({ pressed }) => [
            styles.pickButton,
            { backgroundColor: colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '700' }}>{t('sessions.videoRecord')}</Text>
        </Pressable>
      </View>
      )}
      {busy && progress !== null ? (
        <View style={[styles.progressCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]} testID={`${testID}-progress`}>
          <View style={styles.progressRow}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[styles.progressText, { color: colors.textPrimary }, tabularNums]}>{`${progress}%`}</Text>
            <Pressable
              accessibilityRole="button"
              testID={`${testID}-cancel`}
              onPress={cancel}
              style={({ pressed }) => [styles.cancelButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 12, fontWeight: '700' }}>{t('common.cancel')}</Text>
            </Pressable>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
            <View style={[styles.progressFill, { backgroundColor: colors.accent, width: `${progress}%` }]} />
          </View>
        </View>
      ) : null}
      {error ? (
        <View style={[styles.progressCard, { backgroundColor: colors.bgSurface, borderColor: colors.destructive }]} testID={`${testID}-error`}>
          <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
          {pending && !busy ? (
            <Pressable
              accessibilityRole="button"
              testID={`${testID}-retry`}
              onPress={() => { void run(pending) }}
              style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>{t('common.retry')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  pickButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  progressCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  cancelButton: {
    minHeight: 30,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
  },
  retryButton: {
    minHeight: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
