import React, { useEffect, useRef, useState } from 'react'
import { Modal, Select, Button, Stack, Group, Paper, Text, Badge, Box, Alert } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { ArrowLeftRight, ClipboardList } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { applyTemplate } from '../../api/client'
import { useProgramStore } from '../../store/programStore'
import { useSettingsStore } from '../../store/settingsStore'
import { WEEK_START_DAYS, weekStartForBlock } from '../../utils/weekStart'
import { formatPlannedExercise } from '../../utils/plannedPrescription'
import { hasNonEmptyText, previewSessionHasFeatures } from '../../utils/planAlternatives'
import { toDisplayUnit } from '../../utils/units'
import type { PlannedExercise, SessionAlternative, WeekStartDay } from '@powerlifting/types'

interface PreviewSession {
  date: string
  day: string
  week?: string
  coach_notes?: string
  planned_exercises?: PlannedExercise[]
  alternatives?: SessionAlternative[]
}

interface PreviewResponse {
  status?: string
  missing_maxes?: string[]
  preview_sessions?: PreviewSession[]
  target?: string
  start_date?: string
  week_start_day?: WeekStartDay
  confirmKey?: string
}

interface Props {
  opened: boolean
  onClose: () => void
  sk: string
  onApply: (data: any) => Promise<void>
}

function ApplyPreviewSessionCard({ session, unit }: { session: PreviewSession; unit: 'kg' | 'lb' }) {
  const alternatives = session.alternatives ?? []
  const [selected, setSelected] = useState<string>('primary')
  const activeAlt = selected === 'primary' ? null : alternatives.find((alt) => alt.id === selected) ?? null
  const activeExercises = activeAlt ? activeAlt.planned_exercises : (session.planned_exercises ?? [])
  const activeCoachNotes = activeAlt ? activeAlt.coach_notes : session.coach_notes
  const formatLoad = (kg: number) => `${toDisplayUnit(kg, unit)}${unit}`

  return (
    <Paper withBorder p="sm" radius="md" data-testid={`apply-preview-session-${session.date}`}>
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <Text size="sm" fw={500} className="if-num">{session.date}</Text>
            <Text size="xs" c="dimmed">{session.day}</Text>
          </Group>
          {(session.week || alternatives.length > 0) && (
            <Group gap={4}>
              {session.week && <Badge size="xs" variant="light">{session.week}</Badge>}
              {alternatives.length > 0 && (
                <Badge size="xs" variant="light" color="violet">
                  +{alternatives.length} alt day{alternatives.length !== 1 ? 's' : ''}
                </Badge>
              )}
            </Group>
          )}
        </Group>

        {alternatives.length > 0 && (
          <Group gap={4} wrap="wrap">
            <Button
              size="compact-xs"
              variant={selected === 'primary' ? 'filled' : 'default'}
              onClick={() => setSelected('primary')}
            >
              Primary
            </Button>
            {alternatives.map((alt) => (
              <Button
                key={alt.id}
                size="compact-xs"
                variant={selected === alt.id ? 'filled' : 'default'}
                onClick={() => setSelected(alt.id)}
              >
                {alt.label}
              </Button>
            ))}
          </Group>
        )}

        {activeCoachNotes?.trim() && (
          <Box
            p="6px 8px"
            style={{
              background: 'var(--status-info-bg)',
              border: '1px solid var(--status-info-border)',
              borderRadius: 6,
            }}
          >
            <Group gap={6} wrap="nowrap" align="flex-start">
              <ClipboardList size={12} color="var(--status-info-text)" style={{ marginTop: 2, flexShrink: 0 }} />
              <Text size="xs" style={{ color: 'var(--color-text-primary)', overflowWrap: 'anywhere' }}>
                {activeCoachNotes.trim()}
              </Text>
            </Group>
          </Box>
        )}

        <Stack gap={6}>
          {activeExercises.map((ex, idx) => (
            <Stack key={`${selected}-${idx}`} gap={2}>
              <Group justify="space-between" wrap="wrap" gap="xs">
                <Text size="sm" fw={500}>{ex.name}</Text>
                <Text size="xs" c="dimmed" className="if-num">
                  {formatPlannedExercise(ex, formatLoad)}
                </Text>
              </Group>
              {ex.coach_notes?.trim() && (
                <Text size="xs" style={{ color: 'var(--status-info-text)' }}>
                  Coach: {ex.coach_notes.trim()}
                </Text>
              )}
              {ex.notes?.trim() && (
                <Text size="xs" c="dimmed">
                  Note: {ex.notes.trim()}
                </Text>
              )}
              {(ex.alternatives?.length ?? 0) > 0 && (
                <Stack gap={2} pl="xs" style={{ borderLeft: '2px solid var(--status-info-border)' }}>
                  {(ex.alternatives ?? []).map((sub, subIdx) => (
                    <Group key={subIdx} justify="space-between" wrap="wrap" gap="xs">
                      <Group gap={4} wrap="nowrap">
                        <ArrowLeftRight size={11} color="var(--status-info-text)" />
                        <Text size="xs">{sub.name}</Text>
                      </Group>
                      <Text size="xs" c="dimmed" className="if-num">
                        {formatPlannedExercise(sub, formatLoad)}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              )}
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Paper>
  )
}

export const ApplyModal: React.FC<Props> = ({ opened, onClose, sk, onApply }) => {
  const { t } = useTranslation()
  const [target, setTarget] = useState<string>('new_block')
  const [startDate, setStartDate] = useState<string | null>(new Date().toISOString().split('T')[0])
  const [weekStartDay, setWeekStartDay] = useState<WeekStartDay>('Monday')
  const [loading, setLoading] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewResponse | null>(null)
  const { program } = useProgramStore()
  const unit = useSettingsStore(s => s.unit)
  const idempotencyKey = useRef('')

  useEffect(() => {
    if (opened) {
      setWeekStartDay(weekStartForBlock(program, 'current'))
      setPreview(null)
      setError(null)
      idempotencyKey.current = ''
    }
  }, [opened, program])

  const handleSubmit = async () => {
    setLoading(true)
    setError(null)
    try {
      if (!program) throw new Error('Load the current program before applying a template')
      if (!idempotencyKey.current) idempotencyKey.current = globalThis.crypto.randomUUID()
      const res: PreviewResponse = await applyTemplate(sk, {
        target,
        start_date: startDate || undefined,
        week_start_day: weekStartDay,
      })
      const payload = { ...res, confirmKey: idempotencyKey.current }
      const hasPreviewFeatures = (res.preview_sessions ?? []).some(previewSessionHasFeatures)
      if (
        (res.missing_maxes && res.missing_maxes.length > 0) ||
        !res.preview_sessions?.length ||
        !hasPreviewFeatures
      ) {
        await onApply(payload)
      } else {
        setPreview(payload)
      }
    } catch (err: any) {
      setError(err?.message ?? 'Failed to preview template application')
    } finally {
      setLoading(false)
    }
  }

  const handleConfirm = async () => {
    if (!preview) return
    setConfirming(true)
    setError(null)
    try {
      await onApply(preview)
    } catch (err: any) {
      setError(err?.message ?? 'Failed to apply template')
    } finally {
      setConfirming(false)
    }
  }

  const previewSessions = preview?.preview_sessions ?? []
  const previewHasCoachNotes = previewSessions.some(
    (s) =>
      hasNonEmptyText(s.coach_notes) ||
      (s.planned_exercises ?? []).some((ex) => hasNonEmptyText(ex.coach_notes)),
  )
  const previewHasAlternatives = previewSessions.some(
    (s) =>
      (s.alternatives?.length ?? 0) > 0 ||
      (s.planned_exercises ?? []).some((ex) => (ex.alternatives?.length ?? 0) > 0),
  )
  const previewHighlights = [
    'prescriptions',
    ...(previewHasCoachNotes ? ['coach focus'] : []),
    ...(previewHasAlternatives ? ['alternatives'] : []),
  ]

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={preview ? `${t('templates.applyTitle')} — Preview` : t('templates.applyTitle')}
      size={preview ? 'lg' : 'md'}
    >
      <Stack gap="md">
        {error && <Alert color="red">{error}</Alert>}

        {preview ? (
          <>
            <Text size="xs" c="dimmed">
              Resolved {previewHighlights.join(', ')} for your upcoming sessions.
            </Text>
            <Stack gap="sm" mah={440} style={{ overflowY: 'auto' }}>
              {(preview.preview_sessions ?? []).map((session, idx) => (
                <ApplyPreviewSessionCard
                  key={`${session.date}-${idx}`}
                  session={session}
                  unit={unit as 'kg' | 'lb'}
                />
              ))}
            </Stack>
            <Group justify="flex-end" mt="md">
              <Button variant="subtle" onClick={() => setPreview(null)} disabled={confirming}>
                Back
              </Button>
              <Button onClick={handleConfirm} loading={confirming} data-testid="template-apply-confirm">
                Confirm &amp; Apply
              </Button>
            </Group>
          </>
        ) : (
          <>
            <Select
              label={t('templates.applyWhere')}
              value={target}
              onChange={(v) => setTarget(v || 'new_block')}
              data={[
                { value: 'new_block', label: t('templates.strategyNewBlock') },
                { value: 'append', label: t('templates.strategyAppend') },
                { value: 'replace_incomplete', label: t('templates.strategyReplace') },
              ]}
            />

            <DatePickerInput
              label={t('templates.startDate')}
              placeholder={t('templates.pickDate')}
              value={startDate}
              onChange={setStartDate}
            />

            <Select
              label={t('templates.weekStartDay')}
              value={weekStartDay}
              onChange={(value) => value && setWeekStartDay(value as WeekStartDay)}
              data={WEEK_START_DAYS.map((day) => ({ value: day, label: day }))}
            />

            <Group justify="flex-end" mt="xl">
              <Button variant="subtle" onClick={onClose}>{t('common.cancel')}</Button>
              <Button onClick={handleSubmit} loading={loading} data-testid="template-apply-preview">
                {t('templates.applyButton')}
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  )
}
