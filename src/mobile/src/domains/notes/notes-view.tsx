import type { BlockNote, Program } from '@powerlifting/types'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native'
import { Host, Switch } from '@expo/ui'
import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { SwipeToDeleteRow } from '@/ui/swipe-to-delete-row'
import { MenuView } from '@expo/ui/community/menu'
import { AppIcon } from '@/ui/app-icon'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { blockName as resolveBlockLabel, currentBlockId, fetchBiometricsProgram, normalizeBlockNotes } from '@/domains/biometrics'
import { updateBlockNotes } from './api'

const PAGE_SIZE = 5

function todayString(): string {
  return new Date().toISOString().split('T')[0]
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00`)
  return !Number.isNaN(parsed.getTime())
}

function parseDate(value: string): Date {
  return new Date(`${value}T00:00:00`)
}

function isValidDate(value: string): boolean {
  return isValidIsoDate(value)
}

function formatDateInput(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return date
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function previewText(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return t('notes.emptyNote')
  return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed
}

export interface NotesViewProps {
  testID?: string
}

export function NotesView({ testID = 'notes-view' }: NotesViewProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { readOnly: entryReadOnly, selectedAthlete, access } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [notes, setNotes] = useState<BlockNote[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [newDate, setNewDate] = useState(() => todayString())
  const [newText, setNewText] = useState('')
  const [newPrivate, setNewPrivate] = useState(false)
  const [editingDate, setEditingDate] = useState<string | null>(null)
  const [editDate, setEditDate] = useState('')
  const [editText, setEditText] = useState('')
  const [editPrivate, setEditPrivate] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; key: StringKey } | null>(null)
  const [page, setPage] = useState(0)

  const ownerOnly = Boolean(access?.is_self) && !entryReadOnly

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const loaded = await fetchBiometricsProgram()
        if (!active) return
        setProgram(loaded)
        setNotes(normalizeBlockNotes(loaded.meta?.block_notes, loaded))
        setEditingDate(null)
        setEditDate('')
        setEditText('')
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  const block = useMemo(() => currentBlockId(program), [program])
  const blockLabel = useMemo(() => {
    if (!program) return block
    const match = program.meta.blocks?.find(candidate => String(candidate.id ?? candidate.block_id ?? '') === block)
    const name = (match as { name?: string } | undefined)?.name
    return name && name !== block ? name : resolveBlockLabel(program, block)
  }, [program, block])
  const pageCount = Math.max(1, Math.ceil(notes.length / PAGE_SIZE))
  const visibleNotes = useMemo(
    () => notes.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [notes, page],
  )
  const canAdd = Boolean(newDate && newText.trim()) && !entryReadOnly && !saving

  const persistNotes = useCallback(async (nextNotes: BlockNote[], successKey: StringKey): Promise<boolean> => {
    setSaving(true)
    setMessage(null)
    try {
      const sorted = [...nextNotes].sort((a, b) => b.date.localeCompare(a.date))
      await updateBlockNotes(sorted)
      setNotes(sorted)
      setMessage({ tone: 'success', key: successKey })
      return true
    } catch {
      setMessage({ tone: 'error', key: 'notes.saveFailed' })
      return false
    } finally {
      setSaving(false)
    }
  }, [])

  const startEdit = useCallback((note: BlockNote) => {
    if (entryReadOnly) return
    setEditingDate(note.date)
    setEditDate(note.date)
    setEditText(note.notes)
    setEditPrivate(Boolean(note.private))
  }, [entryReadOnly])

  const clearEdit = useCallback(() => {
    setEditingDate(null)
    setEditDate('')
    setEditText('')
    setEditPrivate(false)
  }, [])

  const addNote = useCallback(async () => {
    const text = newText.trim()
    if (!newDate || !text) return
    if (!isValidIsoDate(newDate)) {
      setMessage({ tone: 'error', key: 'notes.invalidDate' })
      return
    }
    if (notes.some((note) => note.date === newDate)) {
      setMessage({ tone: 'error', key: 'notes.duplicateDate' })
      return
    }
    const now = new Date().toISOString()
    const nextNotes = [{ date: newDate, notes: text, updated_at: now, private: newPrivate }, ...notes]
    const ok = await persistNotes(nextNotes, 'notes.added')
    if (!ok) return
    const index = nextNotes.findIndex((note) => note.date === newDate)
    if (index >= 0) setPage(Math.floor(index / PAGE_SIZE))
    setNewText('')
    setNewPrivate(false)
    setNewDate(todayString())
  }, [newDate, newText, newPrivate, notes, persistNotes])

  const saveEdit = useCallback(async () => {
    const originalDate = editingDate
    const text = editText.trim()
    if (!originalDate || !editDate || !text) return
    if (!isValidIsoDate(editDate)) {
      setMessage({ tone: 'error', key: 'notes.invalidDate' })
      return
    }
    if (notes.some((note) => note.date === editDate && note.date !== originalDate)) {
      setMessage({ tone: 'error', key: 'notes.duplicateDate' })
      return
    }
    const now = new Date().toISOString()
    const nextNotes = notes.map((note) => (
      note.date === originalDate
        ? { ...note, date: editDate, notes: text, updated_at: now, private: editPrivate }
        : note
    ))
    if (await persistNotes(nextNotes, 'notes.updated')) clearEdit()
  }, [editingDate, editDate, editText, editPrivate, notes, persistNotes, clearEdit])

  const removeNote = useCallback((date: string) => {
    if (entryReadOnly || saving) return
    Alert.alert(t('notes.deleteTitle'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.yesDelete'),
        style: 'destructive',
        onPress: async () => {
          const ok = await persistNotes(notes.filter((note) => note.date !== date), 'notes.deleted')
          if (ok && editingDate === date) clearEdit()
        },
      },
    ])
  }, [entryReadOnly, saving, notes, persistNotes, editingDate, clearEdit])

  if (loading) {
    return (
      <View style={[styles.screen, styles.center, { backgroundColor: colors.bgBase }]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (error || !program) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('notes.loadError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="notes-retry"
            onPress={() => { setReloadKey((key) => key + 1) }}
            style={({ pressed }) => [styles.retry, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const readOnly = entryReadOnly || saving

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <View style={styles.headerBlock}>
          <Text style={[styles.headerBlockLabel, { color: colors.textMuted }, tabularNums]}>
            {`${t('notes.blockLabel')}: ${blockLabel}`}
          </Text>
        </View>

        {!readOnly ? (
          <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('notes.dateLabel')}</Text>
            <View style={[styles.dateRow, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
              <DateTimePicker
                value={isValidDate(newDate) ? parseDate(newDate) : new Date()}
                mode="date"
                display="compact"
                presentation="inline"
                accentColor={colors.accent}
                onValueChange={(_event, date) => setNewDate(formatDateInput(date))}
                testID="notes-new-date"
              />
              <Text style={[{ color: colors.textSecondary }, tabularNums]}>{newDate}</Text>
            </View>
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('notes.noteLabel')}</Text>
            <TextInput
              accessibilityLabel={t('notes.noteLabel')}
              testID="notes-new-text"
              value={newText}
              onChangeText={setNewText}
              placeholder={t('notes.placeholder')}
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.input, styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
            {ownerOnly ? (
              <View style={styles.privateRow}>
                <View style={styles.privateCopy}>
                  <Text style={[styles.privateTitle, { color: colors.textPrimary }]}>{t('notes.privateLabel')}</Text>
                  <Text style={[styles.privateHint, { color: colors.textSecondary }]}>{t('notes.privateHint')}</Text>
                </View>
                <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                  <Switch
                    label=""
                    testID="notes-new-private"
                    value={newPrivate}
                    onValueChange={setNewPrivate}
                  />
                </Host>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              testID="notes-new-save"
              disabled={!canAdd}
              onPress={() => { void addNote() }}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.accent, opacity: canAdd ? (pressed ? 0.85 : 1) : 0.5 },
              ]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>{t('notes.saveEntry')}</Text>
            </Pressable>
          </View>
        ) : null}

        {message ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.bgSurface,
                borderColor: message.tone === 'error' ? colors.destructive : colors.borderSubtle,
              },
            ]}
          >
            <Text style={{ color: message.tone === 'error' ? colors.destructive : colors.textSecondary, fontSize: 13 }}>
              {t(message.key)}
            </Text>
          </View>
        ) : null}

        {notes.length === 0 ? (
          <View style={[styles.card, styles.emptyCard, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
              {t('notes.empty')}
            </Text>
          </View>
        ) : (
          <>
            {notes.length > PAGE_SIZE ? (
              <View style={styles.pager}>
                <Text style={{ color: colors.textSecondary, fontSize: 13, ...tabularNums }}>
                  {`${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, notes.length)} / ${notes.length}`}
                </Text>
                <View style={styles.pagerButtons}>
                  <Pressable
                    accessibilityRole="button"
                    testID="notes-page-prev"
                    disabled={page === 0 || Boolean(editingDate)}
                    onPress={() => { setPage((current) => current - 1) }}
                    style={({ pressed }) => [
                      styles.pagerButton,
                      { backgroundColor: colors.bgElevated, opacity: page === 0 || editingDate ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }}>{t('notes.previous')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    testID="notes-page-next"
                    disabled={page + 1 >= pageCount || Boolean(editingDate)}
                    onPress={() => { setPage((current) => current + 1) }}
                    style={({ pressed }) => [
                      styles.pagerButton,
                      { backgroundColor: colors.bgElevated, opacity: page + 1 >= pageCount || editingDate ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }}>{t('notes.next')}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            <View style={styles.list}>
              {visibleNotes.map((note) => {
                const isEditing = editingDate === note.date
                if (isEditing) {
                  return (
                    <View
                      key={note.date}
                      testID="notes-edit-card"
                      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.accent, borderWidth: 1.5 }]}
                    >
                      <View style={styles.editHeader}>
                        <Text style={[styles.editTitle, { color: colors.textPrimary }]}>{t('notes.editTitle')}</Text>
                        <Pressable
                          accessibilityRole="button"
                          testID="notes-edit-cancel"
                          disabled={readOnly}
                          onPress={clearEdit}
                          style={({ pressed }) => [styles.smallButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                        >
                          <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }}>{t('common.cancel')}</Text>
                        </Pressable>
                        {!entryReadOnly ? (
                          <Pressable
                            accessibilityRole="button"
                            testID="notes-edit-delete"
                            disabled={readOnly}
                            onPress={() => { removeNote(note.date) }}
                            style={({ pressed }) => [styles.smallButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                          >
                            <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '600' }}>{t('common.delete')}</Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('notes.dateLabel')}</Text>
                      <View style={[styles.dateRow, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                        <DateTimePicker
                          value={isValidDate(editDate) ? parseDate(editDate) : new Date()}
                          mode="date"
                          display="compact"
                          presentation="inline"
                          accentColor={colors.accent}
                          disabled={readOnly}
                          onValueChange={(_event, date) => setEditDate(formatDateInput(date))}
                          testID="notes-edit-date"
                        />
                        <Text style={[{ color: colors.textSecondary }, tabularNums]}>{editDate}</Text>
                      </View>
                      <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('notes.noteLabel')}</Text>
                      <TextInput
                        accessibilityLabel={t('notes.noteLabel')}
                        testID="notes-edit-text"
                        value={editText}
                        onChangeText={setEditText}
                        multiline
                        editable={!readOnly}
                        style={[styles.input, styles.inputMultiline, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                      />
                      {ownerOnly ? (
                        <View style={styles.privateRow}>
                          <View style={styles.privateCopy}>
                            <Text style={[styles.privateTitle, { color: colors.textPrimary }]}>{t('notes.privateLabel')}</Text>
                            <Text style={[styles.privateHint, { color: colors.textSecondary }]}>{t('notes.privateHint')}</Text>
                          </View>
                          <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
                            <Switch
                              testID="notes-edit-private"
                              value={editPrivate}
                              onValueChange={setEditPrivate}
                              disabled={readOnly}
                            />
                          </Host>
                        </View>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        testID="notes-edit-save"
                        disabled={readOnly || !editDate || !editText.trim()}
                        onPress={() => { void saveEdit() }}
                        style={({ pressed }) => [
                          styles.primaryButton,
                          {
                            backgroundColor: colors.accent,
                            opacity: readOnly || !editDate || !editText.trim() ? 0.5 : pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>{t('common.save')}</Text>
                      </Pressable>
                    </View>
                  )
                }
                return (
                  <SwipeToDeleteRow
                    key={note.date}
                    testID={`notes-row-${note.date}`}
                    disabled={entryReadOnly || saving}
                    onRequestDelete={() => { removeNote(note.date) }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      testID={`notes-card-${note.date}`}
                      onPress={() => { startEdit(note) }}
                      style={({ pressed }) => [
                        styles.card,
                        { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.88 : 1 },
                      ]}
                    >
                      <View style={styles.cardHeaderRow}>
                        <View style={styles.cardHeaderCopy}>
                          <Text style={[styles.cardDate, { color: colors.textPrimary }, tabularNums]}>
                            {formatDate(note.date)}
                          </Text>
                          <Text style={[styles.cardDateRaw, { color: colors.textMuted }, tabularNums]}>{note.date}</Text>
                          {note.private ? (
                            <View style={[styles.privateBadge, { backgroundColor: colors.bgElevated }]}>
                              <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '700' }}>
                                {t('notes.privateBadge')}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {!entryReadOnly ? (
                          <MenuView
                            title={formatDate(note.date)}
                            actions={[{ id: 'delete', title: t('common.delete'), attributes: { destructive: true } }]}
                            onPressAction={() => { removeNote(note.date) }}
                            testID={`notes-menu-${note.date}`}
                          >
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={t('sessions.moreActions')}
                              disabled={saving}
                              style={({ pressed }) => [styles.rowMenuButton, { opacity: pressed ? 0.7 : 1 }]}
                            >
                              <AppIcon ios="ellipsis.circle" android="more_horiz" size={18} color={colors.accent} />
                            </Pressable>
                          </MenuView>
                        ) : null}
                      </View>
                      <Text style={[styles.cardBody, { color: colors.textSecondary }]}>{previewText(note.notes)}</Text>
                    </Pressable>
                  </SwipeToDeleteRow>
                )
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  headerBlock: {
    gap: 4,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 30,
  },
  headerSubtitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  headerBlockLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  inputDate: {
    maxWidth: 220,
  },
  inputMultiline: {
    minHeight: 96,
    paddingTop: 10,
    paddingBottom: 10,
    textAlignVertical: 'top',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  rowMenuButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  privateCopy: {
    flex: 1,
    gap: 2,
  },
  privateTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  privateHint: {
    fontSize: 12,
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallButton: {
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  editHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  editTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  cardHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  cardDate: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardDateRaw: {
    fontSize: 12,
  },
  cardBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  privateBadge: {
    alignSelf: 'flex-start',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pagerButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  pagerButton: {
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  list: {
    gap: 10,
  },
  retry: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
})
