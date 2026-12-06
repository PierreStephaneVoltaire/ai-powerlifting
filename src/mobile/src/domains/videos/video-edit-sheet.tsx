import { useCallback, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { VideoLibraryItem } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { updateSessionVideo } from './api'

export interface VideoEditSheetProps {
  item: VideoLibraryItem | null
  onClose: () => void
  onSaved: () => void
  testID?: string
}

export function VideoEditSheet({ item, onClose, onSaved, testID = 'video-edit-sheet' }: VideoEditSheetProps) {
  if (!item) return null
  return <VideoEditForm key={item.video.video_id} item={item} onClose={onClose} onSaved={onSaved} testID={testID} />
}

interface VideoEditFormProps {
  item: VideoLibraryItem
  onClose: () => void
  onSaved: () => void
  testID?: string
}

function VideoEditForm({ item, onClose, onSaved, testID = 'video-edit-sheet' }: VideoEditFormProps) {
  const colors = useThemeColors()
  const [exerciseName, setExerciseName] = useState(item.video.exercise_name ?? '')
  const [setNumber, setSetNumber] = useState(item.video.set_number != null ? String(item.video.set_number) : '')
  const [notes, setNotes] = useState(item.video.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = useCallback(() => {
    if (busy) return
    onClose()
  }, [busy, onClose])

  const save = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const parsedSet = setNumber.trim() === '' ? undefined : Number(setNumber)
      await updateSessionVideo(
        item.session_date,
        item.video.video_id,
        {
          exerciseName: exerciseName.trim() || undefined,
          ...(parsedSet !== undefined && Number.isInteger(parsedSet) && parsedSet > 0 ? { setNumber: parsedSet } : {}),
          notes: notes.trim() || undefined,
        },
        item.session_id,
      )
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('videos.saveFailed'))
    } finally {
      setBusy(false)
    }
  }, [busy, item, exerciseName, setNumber, notes, onSaved, onClose])

  return (
    <Modal visible animationType="slide" transparent onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.backdropPress} onPress={close} />
        <View style={[styles.sheet, { backgroundColor: colors.bgSurface }]} testID={testID}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
                {item.video.exercise_name || t('videos.title')}
              </Text>
              <Pressable
                accessibilityRole="button"
                testID={`${testID}-close`}
                onPress={close}
                disabled={busy}
                style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.close')}</Text>
              </Pressable>
            </View>
            <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>
              {[item.session_date, item.day, `W${item.week_number}`, item.phase_name].filter(Boolean).join(' · ')}
            </Text>

            {error ? (
              <View style={[styles.banner, { borderColor: colors.destructive }]} testID={`${testID}-error`}>
                <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
              </View>
            ) : null}

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('sessions.videoExercise')}</Text>
            <TextInput
              testID={`${testID}-exercise`}
              value={exerciseName}
              onChangeText={setExerciseName}
              placeholder={t('sessions.videoExercise')}
              placeholderTextColor={colors.textMuted}
              editable={!busy}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('sessions.videoSetNumber')}</Text>
            <TextInput
              testID={`${testID}-set`}
              value={setNumber}
              onChangeText={value => setSetNumber(value.replace(/[^\d]/g, ''))}
              placeholder={t('sessions.videoSetNumber')}
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              editable={!busy}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }, tabularNums]}
            />

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('sessions.videoNotes')}</Text>
            <TextInput
              testID={`${testID}-notes`}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('sessions.videoNotes')}
              placeholderTextColor={colors.textMuted}
              multiline
              editable={!busy}
              style={[styles.input, styles.notesInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />

            <Pressable
              accessibilityRole="button"
              testID={`${testID}-save`}
              disabled={busy}
              onPress={() => { void save() }}
              style={({ pressed }) => [
                styles.saveButton,
                { backgroundColor: colors.accent, opacity: busy ? 0.6 : pressed ? 0.85 : 1 },
              ]}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('common.save')}</Text>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  backdropPress: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '80%',
  },
  sheetBody: {
    padding: 16,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
  },
  closeButton: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  meta: {
    fontSize: 12,
  },
  banner: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 42,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  notesInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  saveButton: {
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
})
