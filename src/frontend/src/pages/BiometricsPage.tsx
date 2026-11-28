import { useUnsavedChanges } from '@/hooks/useUnsavedChanges'
import { useState, useEffect, useRef } from 'react'
import i18n from '@/i18n'
import { Plus, Trash2, Save, Calendar, Droplets, Flame, CheckCircle, XCircle, Moon, Beef } from 'lucide-react'
import { useProgramStore } from '@/store/programStore'
import { useUiStore } from '@/store/uiStore'
import { useAuth } from '@/auth/AuthProvider'
import { useAssistant } from '@/components/assistant/useAssistant'
import {
  Paper, Text, Group, Stack, SimpleGrid, Button, ActionIcon,
  TextInput, Textarea, Select, SegmentedControl, Box,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import type { DietNote } from '@powerlifting/types'
import { recordsInBlock } from '@/utils/blockScope'

export default function BiometricsPage() {
  const { readOnly } = useAuth()
  const { program, updateDietNotes } = useProgramStore()
  const { pushToast } = useUiStore()
  const [notes, setNotes] = useState<DietNote[]>([])
  const [hasChanges, setHasChanges] = useState(false)
  const [page, setPage] = useState(0)
  const entriesRef = useRef<HTMLDivElement>(null)
  useUnsavedChanges(hasChanges)
  const assistant = useAssistant('biometrics', {}, readOnly || hasChanges)

  useEffect(() => {
    if (hasChanges) return
    setNotes(recordsInBlock(program?.diet_notes ?? [], program).sort((a, b) => b.date.localeCompare(a.date)))
  }, [program, hasChanges])

  const pageSize = 2
  const pageCount = Math.ceil(notes.length / pageSize)
  useEffect(() => setPage((current) => Math.min(current, Math.max(0, pageCount - 1))), [pageCount])

  const pager = notes.length > pageSize && <Group justify="space-between" align="center">
    <Text size="sm" c="dimmed">{page * pageSize + 1}–{Math.min((page + 1) * pageSize, notes.length)} of {notes.length}</Text>
    <Group gap="xs">
      <Button variant="default" size="sm" h={44} disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Previous</Button>
      <Button variant="default" size="sm" h={44} disabled={page >= pageCount - 1} onClick={() => setPage((current) => current + 1)}>Next</Button>
    </Group>
  </Group>

  function updateNote(date: string, updates: Partial<DietNote>) {
    setNotes((prev) =>
      prev.map((n) => (n.date === date ? { ...n, ...updates } : n))
    )
    setHasChanges(true)
  }

  function addNote() {
    const today = new Date().toISOString().split('T')[0]
    if (notes.some((n) => n.date === today)) {
      pushToast({ message: 'An entry for today already exists', type: 'error' })
      return
    }
    setNotes((prev) => [{ date: today, notes: '' }, ...prev])
    setPage(0)
    setHasChanges(true)
  }

  function removeNote(date: string) {
    if (!confirm(i18n.t('confirm.deleteBiometric'))) return
    setNotes((prev) => prev.filter((n) => n.date !== date))
    setHasChanges(true)
  }

  async function handleSave() {
    try {
      const sorted = [...notes].sort((a, b) => b.date.localeCompare(a.date))
      await updateDietNotes(sorted)
      setHasChanges(false)
      pushToast({ message: 'Biometrics saved', type: 'success' })
    } catch (err) {
      pushToast({ message: 'Failed to save biometrics', type: 'error' })
    }
  }

  return (
    <Stack gap="md" className="if-mock-page">
      {assistant.drawer}
      <Group justify="space-between" className="if-mock-header">
        <Box>
          <h1 className="if-mock-title">Biometrics</h1>
          <div className="if-mock-subtitle">Track daily nutrition, sleep, and recovery metrics.</div>
        </Box>
        <Group gap="xs">
          {assistant.button}
          {hasChanges && (
            <Button leftSection={<Save size={16} />} onClick={handleSave} disabled={readOnly}>
              Save
            </Button>
          )}
          <Button variant="light" leftSection={<Plus size={16} />}
          disabled={readOnly} onClick={addNote}>
            Add Entry
          </Button>
        </Group>
      </Group>

      <Stack gap="md" ref={entriesRef}>
        {pager}
        {notes.slice(page * pageSize, (page + 1) * pageSize).map((note) => (
          <Paper key={note.date} withBorder p={0} className="if-card">
            <Box p="14px 16px">
            <Stack gap="sm">
              {/* Date Header */}
              <Group justify="space-between">
                <Group gap="xs">
                  <Calendar size={16} style={{ opacity: 0.6 }} />
                  <DatePickerInput
                    value={note.date}
                    valueFormat="YYYY-MM-DD"
                    onChange={(d) => {
                      if (d) {
                        const newDate = d
                        if (notes.some((n) => n.date === newDate && n.date !== note.date)) {
                          pushToast({ message: 'An entry for this date already exists', type: 'error' })
                          return
                        }
                        updateNote(note.date, { date: newDate })
                      }
                    }}
                    size="xs"
                    style={{ width: 'auto' }}
                    disabled={readOnly}
                  />
                </Group>
                <ActionIcon
                  variant="subtle"
                  color="red"
                  onClick={() => removeNote(note.date)}
                  disabled={readOnly}
                >
                  <Trash2 size={16} />
                </ActionIcon>
              </Group>

              {/* Row 1: Calories + Macros */}
              <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
                <Box>
                  <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                    <Flame size={12} />
                    Avg Daily Calories
                  </Text>
                  <TextInput
                    type="number"
                    value={note.avg_daily_calories ?? ''}
                    onChange={(e) => updateNote(note.date, {
                      avg_daily_calories: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })}
                    placeholder="e.g. 2500"
                    size="xs"
                    disabled={readOnly}
                  />
                </Box>

                <Box>
                  <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                    <Beef size={12} />
                    Avg Protein (g)
                  </Text>
                  <TextInput
                    type="number"
                    value={note.avg_protein_g ?? ''}
                    onChange={(e) => updateNote(note.date, {
                      avg_protein_g: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })}
                    placeholder="e.g. 180"
                    size="xs"
                    disabled={readOnly}
                  />
                </Box>

                <Box>
                  <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                    <Text component="span" size="xs" fw={700} c="dimmed">C</Text>
                    Avg Carbs (g)
                  </Text>
                  <TextInput
                    type="number"
                    value={note.avg_carb_g ?? ''}
                    onChange={(e) => updateNote(note.date, {
                      avg_carb_g: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })}
                    placeholder="e.g. 250"
                    size="xs"
                    disabled={readOnly}
                  />
                </Box>

                <Box>
                  <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                    <Text component="span" size="xs" fw={700} c="dimmed">F</Text>
                    Avg Fat (g)
                  </Text>
                  <TextInput
                    type="number"
                    value={note.avg_fat_g ?? ''}
                    onChange={(e) => updateNote(note.date, {
                      avg_fat_g: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })}
                    placeholder="e.g. 80"
                    size="xs"
                    disabled={readOnly}
                  />
                </Box>
              </SimpleGrid>

              {/* Row 2: Sleep + Water + Consistency */}
              <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                <Box>
                  <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                    <Moon size={12} />
                    Avg Sleep (hrs/night)
                  </Text>
                  <TextInput
                    type="number"
                    value={note.avg_sleep_hours ?? ''}
                    onChange={(e) => updateNote(note.date, {
                      avg_sleep_hours: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                    })}
                    placeholder="e.g. 7.5"
                    step={0.5}
                    size="xs"
                    disabled={readOnly}
                  />
                </Box>

                <Box>
                  <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                    <Droplets size={12} />
                    Water Intake
                  </Text>
                  <Group gap="xs" wrap="nowrap">
                    <TextInput
                      type="number"
                      value={note.water_intake ?? ''}
                      onChange={(e) => updateNote(note.date, {
                        water_intake: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                      })}
                      placeholder="e.g. 2.5"
                      step={0.1}
                      style={{ flex: 1 }}
                      size="xs"
                      disabled={readOnly}
                    />
                    <Select
                      value={note.water_unit || 'litres'}
                      onChange={(v) => updateNote(note.date, {
                        water_unit: (v || 'litres') as 'litres' | 'cups',
                      })}
                      data={[
                        { value: 'litres', label: 'L' },
                        { value: 'cups', label: 'cups' },
                      ]}
                      size="xs"
                      style={{ width: 80 }}
                      disabled={readOnly}
                    />
                  </Group>
                </Box>

                <Box>
                  <Text size="xs" c="dimmed" style={{ marginBottom: 4 }}>Nutrition Consistency</Text>
                  <SegmentedControl
                    fullWidth
                    size="xs"
                    value={
                      note.consistent === true ? 'consistent'
                      : note.consistent === false ? 'on_off'
                      : ''
                    }
                    onChange={(v) => {
                      if (v === 'consistent') updateNote(note.date, { consistent: true })
                      else if (v === 'on_off') updateNote(note.date, { consistent: false })
                    }}
                    data={[
                      {
                        value: 'consistent',
                        label: (
                          <Group gap={4} wrap="nowrap">
                            <CheckCircle size={12} />
                            <Text size="xs">Consistent</Text>
                          </Group>
                        ),
                      },
                      {
                        value: 'on_off',
                        label: (
                          <Group gap={4} wrap="nowrap">
                            <XCircle size={12} />
                            <Text size="xs">On & Off</Text>
                          </Group>
                        ),
                      },
                    ]}
                    disabled={readOnly}
                  />
                </Box>
              </SimpleGrid>

              {/* Notes Textarea */}
              <Textarea
                value={note.notes}
                onChange={(e) => updateNote(note.date, { notes: e.currentTarget.value })}
                autosize
                minRows={2}
                placeholder="Notes, observations, how you felt..."
                size="xs"
                disabled={readOnly}
              />
            </Stack>
            </Box>
          </Paper>
        ))}
      </Stack>

      {notes.length > pageSize && <Group justify="space-between" align="center">
        <Text size="sm" c="dimmed">{page * pageSize + 1}–{Math.min((page + 1) * pageSize, notes.length)} of {notes.length}</Text>
        <Group gap="xs">
          <Button variant="default" size="sm" h={44} disabled={page === 0} onClick={() => { setPage((current) => current - 1); entriesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>Previous</Button>
          <Button variant="default" size="sm" h={44} disabled={page >= pageCount - 1} onClick={() => { setPage((current) => current + 1); entriesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>Next</Button>
        </Group>
      </Group>}

      {notes.length === 0 && (
        <Text ta="center" py={48} c="dimmed">
          No biometrics entries yet. Click &quot;Add Entry&quot; to get started.
        </Text>
      )}
    </Stack>
  )
}
