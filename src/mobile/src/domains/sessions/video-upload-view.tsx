import { useCallback, useEffect, useRef, useState } from 'react'
import { launchCameraAsync, launchImageLibraryAsync, MediaTypeOptions, requestCameraPermissionsAsync, requestMediaLibraryPermissionsAsync } from 'expo-image-picker'
import { File } from 'expo-file-system'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { isValidVideoType, MAX_VIDEO_BYTES, uploadVideo } from './media-api'

const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
}

function mimeTypeFromFilename(filename: string): string {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_MIME_BY_EXTENSION[extension] ?? ''
}

export interface VideoUploadViewProps {
  sessionDate: string
  sessionId?: string
  disabled?: boolean
  onUploaded: () => void
}

export function VideoUploadView({ sessionDate, sessionId, disabled = false, onUploaded }: VideoUploadViewProps) {
  const colors = useThemeColors()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const activeRef = useRef(false)

  useEffect(() => () => { activeRef.current = false }, [])

  const pickAndUpload = useCallback(async (source: 'library' | 'camera') => {
    if (busy || activeRef.current) return
    activeRef.current = true
    setError(null)
    setProgress(null)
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
      setBusy(true)
      setProgress(0)
      await uploadVideo({
        sessionDate,
        fileUri: uri,
        filename,
        mimeType,
        size,
        sessionId,
        onProgress: percent => { setProgress(percent) },
      })
      onUploaded()
    } catch {
      setError(t('sessions.videoUploadFailed'))
    } finally {
      setBusy(false)
      setProgress(null)
      activeRef.current = false
    }
  }, [busy, sessionDate, sessionId, onUploaded])

  return (
    <View style={styles.container}>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          testID="session-video-upload"
          disabled={busy || disabled}
          onPress={() => { void pickAndUpload('library') }}
          style={({ pressed }) => [
            styles.pickButton,
            {
              backgroundColor: colors.accent,
              opacity: busy || disabled ? 0.5 : pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('sessions.videoUpload')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="session-video-record"
          disabled={busy || disabled}
          onPress={() => { void pickAndUpload('camera') }}
          style={({ pressed }) => [
            styles.pickButton,
            {
              backgroundColor: colors.bgElevated,
              opacity: busy || disabled ? 0.5 : pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '700' }}>{t('sessions.videoRecord')}</Text>
        </Pressable>
      </View>
      {busy && progress !== null ? (
        <View style={[styles.progressCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.progressRow}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[styles.progressText, { color: colors.textPrimary }, tabularNums]}>{`${progress}%`}</Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
            <View style={[styles.progressFill, { backgroundColor: colors.accent, width: `${progress}%` }]} />
          </View>
        </View>
      ) : null}
      {error ? (
        <View style={[styles.progressCard, { backgroundColor: colors.bgSurface, borderColor: colors.destructive }]}>
          <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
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
})
