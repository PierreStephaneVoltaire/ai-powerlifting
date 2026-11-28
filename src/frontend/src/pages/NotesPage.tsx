import { useState, useEffect, useRef } from 'react'
import i18n from '@/i18n'
import { Save, BookOpen, Plus, Trash2, Calendar, X, Lock } from 'lucide-react'
import { useProgramStore } from '@/store/programStore'
import { useUiStore } from '@/store/uiStore'
import { useAuth } from '@/auth/AuthProvider'
import {
  Paper, Text, Group, Stack, Button, Textarea, Box, ActionIcon, Switch, Badge,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import type { BlockNote } from '@powerlifting/types'
import { recordsInBlock } from '@/utils/blockScope'
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges'

function todayString(): string {
  return new Date().toISOString().split('T')[0]
}

function normalizeDate(note: Partial<BlockNote>, fallbackDate: string): string {
  const dated = typeof note.date === 'string' ? note.date.trim() : ''
  if (dated) return dated
  const updatedAt = typeof note.updated_at === 'string' ? note.updated_at.slice(0, 10) : ''
  return updatedAt || fallbackDate
}

function sortNotes(notes: BlockNote[]): BlockNote[] {
  return [...notes].sort((a, b) => b.date.localeCompare(a.date))
}

function normalizeNotes(rawNotes: BlockNote[] | undefined, fallbackDate: string): BlockNote[] {
  const byDate = new Map<string, BlockNote>()

  for (const raw of rawNotes ?? []) {
    const date = normalizeDate(raw, fallbackDate)
    const updatedAt = raw.updated_at || new Date().toISOString()
    const notes = (raw.notes || '').trim()
    const existing = byDate.get(date)

    if (!existing) {
      byDate.set(date, { ...raw, date, notes, updated_at: updatedAt })
      continue
    }

    byDate.set(date, {
      ...existing,
      notes: [existing.notes, notes].filter(Boolean).join('\n\n'),
      updated_at: existing.updated_at > updatedAt ? existing.updated_at : updatedAt,
    })
  }

  return sortNotes([...byDate.values()])
}

function formatDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return date
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function previewText(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return 'Empty note'
  return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed
}

export default function NotesPage() {
  const { readOnly, mapped_pk, own_athlete_pk } = useAuth()
  const isOwnLog = Boolean(own_athlete_pk) && mapped_pk === own_athlete_pk
  const { program, updateBlockNotes } = useProgramStore()
  const { pushToast } = useUiStore()
  const [notes, setNotes] = useState<BlockNote[]>([])
  const [newDate, setNewDate] = useState(todayString())
  const [newText, setNewText] = useState('')
  const [newPrivate, setNewPrivate] = useState(false)
  const [editingDate, setEditingDate] = useState<string | null>(null)
  const [editDate, setEditDate] = useState('')
  const [editText, setEditText] = useState('')
  const [editPrivate, setEditPrivate] = useState(false)
  const [saving, setSaving] = useState(false)
  const [page, setPage] = useState(0)
  const notesListRef = useRef<HTMLDivElement>(null)
  const pageCount = Math.ceil(notes.length / 5)
  const visibleNotes = notes.slice(page * 5, page * 5 + 5)
  const editingNote = notes.find((note) => note.date === editingDate)
  const editingDirty = Boolean(editingNote && (editDate !== editingNote.date || editText !== editingNote.notes || editPrivate !== Boolean(editingNote.private)))
  useUnsavedChanges(Boolean(newText.trim()) || editingDirty)
  const pager = (scrollToList = false) => <Group justify="space-between" align="center">
    <Text size="sm" c="dimmed">{page * 5 + 1}–{Math.min((page + 1) * 5, notes.length)} of {notes.length} notes</Text>
    <Group gap="xs">
      <Button variant="default" size="sm" h={44} onClick={() => { setPage((current) => current - 1); if (scrollToList) notesListRef.current?.scrollIntoView({ block: 'start' }) }} disabled={page === 0 || Boolean(editingDate)}>Previous</Button>
      <Button variant="default" size="sm" h={44} onClick={() => { setPage((current) => current + 1); if (scrollToList) notesListRef.current?.scrollIntoView({ block: 'start' }) }} disabled={page + 1 >= pageCount || Boolean(editingDate)}>Next</Button>
    </Group>
  </Group>

  useEffect(() => {
    if (program) {
      setNotes(normalizeNotes(recordsInBlock(program.meta?.block_notes, program, 'current', 'meta.block_notes'), program.meta?.program_start || todayString()))
      setEditingDate(null)
      setEditDate('')
      setEditText('')
    }
  }, [program])

  useEffect(() => {
    setPage((current) => Math.min(current, Math.max(0, pageCount - 1)))
  }, [pageCount])

  useEffect(() => {
    if (!editingDate) return
    const index = notes.findIndex((note) => note.date === editingDate)
    if (index >= 0) setPage(Math.floor(index / 5))
  }, [editingDate, notes])

  async function persistNotes(nextNotes: BlockNote[], successMessage: string): Promise<boolean> {
    setSaving(true)
    try {
      const sorted = sortNotes(nextNotes)
      await updateBlockNotes(sorted)
      setNotes(sorted)
      pushToast({ message: successMessage, type: 'success' })
      return true
    } catch {
      pushToast({ message: 'Failed to save notes', type: 'error' })
      return false
    } finally {
      setSaving(false)
    }
  }

  function startEdit(note: BlockNote) {
    if (readOnly) return
    if (editingDirty && !window.confirm(i18n.t('confirm.discardNote'))) return
    setEditingDate(note.date)
    setEditDate(note.date)
    setEditText(note.notes)
    setEditPrivate(Boolean(note.private))
  }

  function clearEdit() {
    setEditingDate(null)
    setEditDate('')
    setEditText('')
    setEditPrivate(false)
  }

  function cancelEdit() {
    if (editingDirty && !window.confirm(i18n.t('confirm.discardNote'))) return
    clearEdit()
  }

  async function addNote() {
    const text = newText.trim()
    if (!newDate || !text) return
    if (notes.some((note) => note.date === newDate)) {
      pushToast({ message: 'A note for this date already exists. Click that card to edit it.', type: 'error' })
      return
    }

    const now = new Date().toISOString()
    const nextNotes = sortNotes([{ date: newDate, notes: text, updated_at: now, private: newPrivate }, ...notes])
    if (!await persistNotes(
      nextNotes,
      'Note added'
    )) return
    setPage(Math.floor(nextNotes.findIndex((note) => note.date === newDate) / 5))
    setNewText('')
    setNewPrivate(false)
    setNewDate(todayString())
  }

  async function saveEdit() {
    const originalDate = editingDate
    const text = editText.trim()
    if (!originalDate || !editDate || !text) return
    if (notes.some((note) => note.date === editDate && note.date !== originalDate)) {
      pushToast({ message: 'A note for this date already exists', type: 'error' })
      return
    }

    const now = new Date().toISOString()
    const nextNotes = notes.map((note) => (
      note.date === originalDate
        ? { ...note, date: editDate, notes: text, updated_at: now, private: editPrivate }
        : note
    ))
    if (await persistNotes(nextNotes, 'Note updated')) clearEdit()
  }

  async function removeNote(date: string) {
    if (!confirm(i18n.t('confirm.deleteNote'))) return
    if (await persistNotes(notes.filter((note) => note.date !== date), 'Note deleted') && editingDate === date) clearEdit()
  }

  if (!program) return null

  const canAdd = Boolean(newDate && newText.trim()) && !readOnly && !saving && !editingDirty
  return (
    <Stack gap="md" className="if-mock-page">
      <Group justify="space-between" align="flex-start" className="if-mock-header">
        <Box>
          <h1 className="if-mock-title">Notes</h1>
          <div className="if-mock-subtitle">Dated training context for exports and analysis.</div>
        </Box>
      </Group>

      <Paper withBorder p={0} radius="md" className="if-card">
        <Box p="14px 16px">
        <Stack gap="sm">
          <Group gap="xs">
            <Calendar size={16} style={{ opacity: 0.6 }} />
            <DatePickerInput
              value={newDate}
              valueFormat="YYYY-MM-DD"
              onChange={(date) => date && setNewDate(date)}
              size="xs"
              disabled={readOnly || saving}
              w={180}
              data-testid="notes-new-date"
            />
          </Group>
          <Textarea
            value={newText}
            onChange={(e) => setNewText(e.currentTarget.value)}
            autosize
            minRows={3}
            placeholder="Write a dated program note..."
            disabled={readOnly || saving}
            data-testid="notes-new-text"
          />
          <Group justify="space-between">
            {isOwnLog ? <Switch
              label="Private"
              description="Only you can see this entry"
              checked={newPrivate}
              onChange={(e) => setNewPrivate(e.currentTarget.checked)}
              disabled={readOnly || saving}
              data-testid="notes-new-private"
            /> : <span />}
            <Button
              leftSection={<Plus size={16} />}
              disabled={!canAdd}
              loading={saving}
              onClick={addNote}
              data-testid="notes-new-save"
            >
              Save Entry
            </Button>
          </Group>
        </Stack>
        </Box>
      </Paper>

      {notes.length > 5 && pager()}
      {editingDate && notes.length > 5 && <Text size="xs" c="dimmed">Save or cancel the open edit before changing pages.</Text>}
      {editingDirty && <Text size="xs" c="dimmed">Save or cancel the open note edit before adding another note.</Text>}

      <Stack gap="md" ref={notesListRef}>
        {visibleNotes.map((note) => {
          const isEditing = editingDate === note.date

          if (isEditing) {
            return (
              <Paper key={note.date} withBorder p={0} radius="md" className="if-card" data-testid="program-note-card">
                <Box p="14px 16px">
                <Stack gap="sm">
                  <Group justify="space-between" align="center">
                    <Group gap="xs">
                      <BookOpen size={18} />
                      <Text fw={600}>Edit Program Note</Text>
                    </Group>
                    <Group gap="xs">
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        onClick={cancelEdit}
                        disabled={saving}
                        aria-label="Cancel edit"
                        data-testid="program-note-edit-cancel"
                      >
                        <X size={16} />
                      </ActionIcon>
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        onClick={() => removeNote(note.date)}
                        disabled={saving || readOnly}
                        aria-label="Delete note"
                        data-testid="program-note-delete"
                      >
                        <Trash2 size={16} />
                      </ActionIcon>
                    </Group>
                  </Group>

                  <Group gap="xs" align="flex-end">
                    <Calendar size={16} style={{ opacity: 0.6, marginBottom: 8 }} />
                    <DatePickerInput
                      label="Date"
                      value={editDate}
                      valueFormat="YYYY-MM-DD"
                      onChange={(date) => date && setEditDate(date)}
                      size="xs"
                      disabled={saving || readOnly}
                      w={180}
                      data-testid="program-note-date"
                    />
                    {note.updated_at && (
                      <Text size="xs" c="dimmed" mb={6}>
                        Updated {new Date(note.updated_at).toLocaleString()}
                      </Text>
                    )}
                  </Group>

                  <Textarea
                    value={editText}
                    onChange={(e) => setEditText(e.currentTarget.value)}
                    autosize
                    minRows={4}
                    maxRows={18}
                    disabled={saving || readOnly}
                    data-testid="program-note-text"
                  />

                  {isOwnLog && <Switch
                    label="Private"
                    description="Only you can see this entry"
                    checked={editPrivate}
                    onChange={(e) => setEditPrivate(e.currentTarget.checked)}
                    disabled={saving || readOnly}
                    data-testid="program-note-private"
                  />}

                  <Group justify="flex-end">
                    <Button variant="subtle" onClick={cancelEdit} disabled={saving}>
                      Cancel
                    </Button>
                    <Button
                      leftSection={<Save size={16} />}
                      onClick={saveEdit}
                      disabled={saving || readOnly || !editDate || !editText.trim()}
                      loading={saving}
                      data-testid="program-note-edit-save"
                    >
                      Save
                    </Button>
                  </Group>
                </Stack>
                </Box>
              </Paper>
            )
          }

          return (
            <Paper
              key={note.date}
              withBorder
              p={0}
              radius="md"
              className="if-card"
              onClick={() => startEdit(note)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  startEdit(note)
                }
              }}
              role={readOnly ? undefined : 'button'}
              tabIndex={readOnly ? undefined : 0}
              style={{ cursor: readOnly ? 'default' : 'pointer' }}
              data-testid="program-note-card"
            >
              <Box p="14px 16px">
              <Group justify="space-between" align="flex-start" gap="md">
                <Box style={{ flex: 1 }}>
                  <Group gap="xs" mb={6}>
                    <Calendar size={16} style={{ opacity: 0.6 }} />
                    <Text fw={700}>{formatDate(note.date)}</Text>
                    <Text size="xs" c="dimmed">{note.date}</Text>
                    {note.private && (
                      <Badge size="xs" variant="light" color="gray" leftSection={<Lock size={10} />} data-testid="program-note-private-badge">
                        Private
                      </Badge>
                    )}
                  </Group>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {previewText(note.notes)}
                  </Text>
                </Box>
                {!readOnly && (
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    disabled={saving}
                    onClick={(event) => {
                      event.stopPropagation()
                      removeNote(note.date)
                    }}
                    aria-label="Delete note"
                    data-testid="program-note-delete"
                  >
                    <Trash2 size={16} />
                  </ActionIcon>
                )}
              </Group>
              </Box>
            </Paper>
          )
        })}
      </Stack>

      {notes.length > 5 && pager(true)}

      {notes.length === 0 && (
        <Text ta="center" py={48} c="dimmed">
          No notes yet. Write a note above to add the first dated entry.
        </Text>
      )}
    </Stack>
  )
}
