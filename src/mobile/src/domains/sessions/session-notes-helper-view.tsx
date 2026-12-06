import type { Session } from '@powerlifting/types'
import { useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { draftSessionNotes } from './api'

type NotesHelperAnswers = Record<'overall' | 'technique' | 'failedSets' | 'skippedWork' | 'rpeMismatch' | 'plannedVsExecuted' | 'freeText', string>

const emptyAnswers: NotesHelperAnswers = {
  overall: '',
  technique: '',
  failedSets: '',
  skippedWork: '',
  rpeMismatch: '',
  plannedVsExecuted: '',
  freeText: '',
}

const NOTES_HELPER_FIELDS: { key: keyof NotesHelperAnswers; labelKey: StringKey; testID: string }[] = [
  { key: 'overall', labelKey: 'sessions.notesHelperOverall', testID: 'notes-helper-overall' },
  { key: 'technique', labelKey: 'sessions.notesHelperTechnique', testID: 'notes-helper-technique' },
  { key: 'failedSets', labelKey: 'sessions.notesHelperFailedSets', testID: 'notes-helper-failed-sets' },
  { key: 'skippedWork', labelKey: 'sessions.notesHelperSkippedWork', testID: 'notes-helper-skipped-work' },
  { key: 'rpeMismatch', labelKey: 'sessions.notesHelperLoadMismatch', testID: 'notes-helper-load-mismatch' },
  { key: 'plannedVsExecuted', labelKey: 'sessions.notesHelperPlannedVsExecuted', testID: 'notes-helper-planned-vs-executed' },
  { key: 'freeText', labelKey: 'sessions.notesHelperOther', testID: 'notes-helper-other' },
]

export interface SessionNotesHelperViewProps {
  session: Session
  sessionIndex: number
  currentNotes: string
  onClose: () => void
  onInsert: (notes: string) => void
}

export function SessionNotesHelperView({ session, sessionIndex, currentNotes, onClose, onInsert }: SessionNotesHelperViewProps) {
  const colors = useThemeColors()
  const [answers, setAnswers] = useState<NotesHelperAnswers>({ ...emptyAnswers })
  const [draft, setDraft] = useState('')
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const updateAnswer = (field: keyof NotesHelperAnswers, value: string) => {
    setAnswers(previous => ({ ...previous, [field]: value }))
  }

  const generate = async () => {
    if (generating) return
    setGenerating(true)
    setError(null)
    try {
      const result = await draftSessionNotes(session.date, sessionIndex, { session, answers })
      setDraft(result.notes ?? '')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setGenerating(false)
    }
  }

  const insert = () => {
    const trimmed = draft.trim()
    if (!trimmed) return
    const base = currentNotes.trim()
    onInsert(base ? `${base}

${trimmed}` : trimmed)
    onClose()
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.backdropPress}
          onPress={onClose}
        />
        <View testID="session-notes-helper-sheet" style={[styles.sheet, { backgroundColor: colors.bgSurface }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {t('sessions.notesHelperTitle')}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="session-notes-helper-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {error ? (
              <View testID="session-notes-helper-error" style={[styles.errorCard, { borderColor: colors.destructive }]}>
                <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
              </View>
            ) : null}

            {NOTES_HELPER_FIELDS.map(field => (
              <View key={field.key} style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t(field.labelKey)}</Text>
                <TextInput
                  value={answers[field.key] ?? ''}
                  onChangeText={text => { updateAnswer(field.key, text) }}
                  multiline
                  placeholderTextColor={colors.textMuted}
                  testID={field.testID}
                  accessibilityLabel={t(field.labelKey)}
                  style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
                />
              </View>
            ))}

            {draft.trim() ? (
              <View style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('sessions.notesHelperDraft')}</Text>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  multiline
                  testID="notes-helper-draft"
                  accessibilityLabel={t('sessions.notesHelperDraft')}
                  style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                />
              </View>
            ) : null}

            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                testID="notes-helper-draft-button"
                disabled={generating}
                onPress={() => { void generate() }}
                style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.accent, opacity: generating ? 0.5 : pressed ? 0.85 : 1 }]}
              >
                {generating ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('sessions.notesHelperGenerate')}</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="notes-helper-insert"
                disabled={!draft.trim()}
                onPress={insert}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  {
                    borderColor: colors.borderSubtle,
                    backgroundColor: colors.bgElevated,
                    opacity: draft.trim() ? (pressed ? 0.85 : 1) : 0.5,
                  },
                ]}
              >
                <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('sessions.notesHelperInsert')}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  backdropPress: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 14,
    maxHeight: '85%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  closeButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  sheetBody: {
    padding: 16,
    paddingTop: 4,
    gap: 10,
    paddingBottom: 34,
  },
  errorCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  fieldBlock: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  fieldInput: {
    minHeight: 64,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
})
