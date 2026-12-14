import { useCallback, useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import DraftNumberInput from '@/components/sessions/DraftNumberInput'
import { Link } from 'react-router'
import { CheckCircle, ExternalLink, Save, Search, Target, Trophy } from 'lucide-react'
import {
  Accordion,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core'
import { useCompetitionsStore } from '@/store/competitionsStore'
import { useUiStore } from '@/store/uiStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useAuth } from '@/auth/AuthProvider'
import { calculateDots } from '@/utils/dots'
import { fromDisplayUnit, fromDisplayBodyweight, toDisplayBodyweight, toDisplayUnit } from '@/utils/units'
import type {
  UserCompetition,
  UserCompetitionUpdate,
  LiftResults,
  PostMeetReport,
  CompetitionLift,
  CompetitionAttempt,
  CompetitionAttemptResult
} from '@powerlifting/types'

const STATUS_COLORS: Record<string, string> = {
  available: 'gray', optional: 'yellow', confirmed: 'blue', completed: 'green', skipped: 'dark',
}
const STATUS_LABELS: Record<string, string> = {
  available: 'Available', optional: 'Optional', confirmed: 'Confirmed', completed: 'Completed', skipped: 'Skipped',
}
const STATUS_OPTIONS = [
  { value: 'available', label: 'Available' },
  { value: 'optional', label: 'Optional' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'completed', label: 'Completed' },
  { value: 'skipped', label: 'Skipped' },
]

const LIFT_LABELS: Record<CompetitionLift, string> = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' }
const ATTEMPT_ROWS: Array<{ lift: CompetitionLift; attempt_number: 1 | 2 | 3 }> = (
  ['squat', 'bench', 'deadlift'] as CompetitionLift[]
).flatMap((lift) => ([1, 2, 3] as const).map((attempt_number) => ({ lift, attempt_number })))
const ATTEMPT_RESULT_OPTIONS: Array<{ value: CompetitionAttemptResult; label: string }> = [
  { value: 'made', label: 'Made' }, { value: 'missed', label: 'Missed' }, { value: 'not_taken', label: 'Not taken' },
]

function effectiveRegistrationStatus(comp: UserCompetition): string {
  if (comp.cancelled) return 'cancelled'
  if (comp.registration_end_date && comp.registration_status === 'open') {
    if (new Date(comp.registration_end_date) < new Date()) return 'closed'
  }
  return comp.registration_status
}

function formatDateRange(comp: UserCompetition): string {
  const start = new Date(comp.start_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  if (comp.end_date) {
    const end = new Date(comp.end_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    return start + ' \u2013 ' + end
  }
  return start
}

function normalizeAttempt(raw: Partial<CompetitionAttempt> | undefined, lift: CompetitionLift, attempt_number: 1 | 2 | 3): CompetitionAttempt {
  const result = raw?.result === 'made' || raw?.result === 'missed' || raw?.result === 'not_taken' ? raw.result : 'not_taken'
  return {
    attempt_id: raw?.attempt_id,
    lift, attempt_number,
    kg: typeof raw?.kg === 'number' && Number.isFinite(raw.kg) ? raw.kg : null,
    result,
    miss_reasons: [],
    miss_category: null,
  }
}

function reportFromComp(comp: UserCompetition): PostMeetReport {
  const existingAttempts = comp.post_meet_report?.attempts || []
  const attempts = ATTEMPT_ROWS.map(({ lift, attempt_number }) => {
    const raw = existingAttempts.find((a) => a.lift === lift && a.attempt_number === attempt_number)
    if (raw) return normalizeAttempt(raw, lift, attempt_number)
    return normalizeAttempt(undefined, lift, attempt_number)
  })
  return {
    attempts,
    sleep_hours: comp.post_meet_report?.sleep_hours ?? null,
    travel_notes: comp.post_meet_report?.travel_notes ?? '',
    warmup_timing: comp.post_meet_report?.warmup_timing ?? '',
    pre_meet_food: comp.post_meet_report?.pre_meet_food ?? '',
    during_meet_food: comp.post_meet_report?.during_meet_food ?? '',
    caffeine_mg: comp.post_meet_report?.caffeine_mg ?? null,
    caffeine_timing: comp.post_meet_report?.caffeine_timing ?? '',
    equipment_issues: comp.post_meet_report?.equipment_issues ?? '',
    commands_missed: comp.post_meet_report?.commands_missed ?? '',
    attempt_selection_grade: comp.post_meet_report?.attempt_selection_grade ?? null,
    notes: comp.post_meet_report?.notes ?? '',
  }
}

function deriveResultsFromReport(report: PostMeetReport): LiftResults {
  const best = { squat_kg: 0, bench_kg: 0, deadlift_kg: 0 }
  for (const a of report.attempts) {
    if (a.result !== 'made' || typeof a.kg !== 'number') continue
    if (a.lift === 'squat') best.squat_kg = Math.max(best.squat_kg, a.kg)
    if (a.lift === 'bench') best.bench_kg = Math.max(best.bench_kg, a.kg)
    if (a.lift === 'deadlift') best.deadlift_kg = Math.max(best.deadlift_kg, a.kg)
  }
  return { ...best, total_kg: best.squat_kg + best.bench_kg + best.deadlift_kg }
}

function formatAttemptSummary(report?: PostMeetReport): string {
  if (!report?.attempts?.length) return ''
  const made = report.attempts.filter((a) => a.result === 'made').length
  const missed = report.attempts.filter((a) => a.result === 'missed').length
  return made + '/9 made' + (missed > 0 ? ', ' + missed + ' missed' : '')
}

function venueDisplay(comp: UserCompetition): string {
  return [comp.venue_city, comp.venue_state, comp.venue_country].filter(Boolean).join(', ') || 'No venue'
}

const EMPTY_COMP: UserCompetition = {
  master_id: '', name: '', start_date: '', end_date: null,
  federation_label: '', federation_slug: null, federation_website_url: null,
  venue_name: null, venue_address: null, venue_city: null, venue_state: null, venue_country: '',
  venue_postal_code: null,
  website_url: null, testing_status: 'unknown', registration_status: 'unknown',
  registration_url: null, registration_end_date: null, source_url: null, source_name: null,
  last_verified_at: null, event_type: null, cancelled: false,
  user_status: 'available', weight_class_kg: null, body_weight_kg: null,
  targets: null, results: null, post_meet_report: null, hotel_required: false,
  counts_toward_federation_ids: [], between_comp_plan: null, comp_day_protocol: null,
  decision_date: null, attempt_selection: null,
  projected_at_t_minus_1w: null, projection_snapshot_date: null,
  exclude_from_calibration: false,
  notes: '', created_at: '', updated_at: '',
  units: 'kg',
}

const ALL_STATES = '__all__'

function isPositive(value: number): boolean {
  return value > 0
}

function isNonNegative(value: number): boolean {
  return value >= 0
}

export default function CompetitionsPage() {
  const { readOnly, ranking_country, ranking_region, loading: authLoading, person_pk, mapped_pk } = useAuth()
  const { competitions, isLoading, loadAll, patch, complete } = useCompetitionsStore()
  const { pushToast } = useUiStore()
  const { sex } = useSettingsStore()

  const rankingCountry = ranking_country
  const [selectedState, setSelectedState] = useState<string | null>(ranking_region)
  const stateFilter = selectedState && selectedState !== ALL_STATES ? selectedState : null

  const [showCompleteModal, setShowCompleteModal] = useState<string | null>(null)
  const [completeForm, setCompleteForm] = useState<{ body_weight_kg: number; unit: 'kg' | 'lb'; report: PostMeetReport }>({
    body_weight_kg: 0, unit: 'kg', report: reportFromComp(EMPTY_COMP),
  })

  const [drafts, setDrafts] = useState<Record<string, UserCompetitionUpdate>>({})
  const [savingId, setSavingId] = useState<string | null>(null)

  useEffect(() => {
    if (authLoading) return
    loadAll({ country: rankingCountry ?? undefined })
  }, [authLoading, person_pk, mapped_pk, rankingCountry, loadAll])

  const stateOptions = useMemo(() => {
    const states = Array.from(new Set(competitions.map((comp) => comp.venue_state).filter((state): state is string => Boolean(state)))).sort()
    return [{ value: ALL_STATES, label: 'All States' }, ...states.map((state) => ({ value: state, label: state }))]
  }, [competitions])

  const handleSearch = useCallback(() => {
    loadAll({ country: rankingCountry ?? undefined })
  }, [person_pk, mapped_pk, rankingCountry, loadAll])

  function setDraft(masterId: string, updates: UserCompetitionUpdate) {
    setDrafts((prev) => ({ ...prev, [masterId]: { ...(prev[masterId] || {}), ...updates } }))
  }

  function clearDraft(masterId: string) {
    setDrafts((prev) => {
      const next = { ...prev }
      delete next[masterId]
      return next
    })
  }

  function effectiveComp(masterId: string, comp: UserCompetition): UserCompetition {
    const draft = drafts[masterId]
    if (!draft) return comp
    return { ...comp, ...draft }
  }

  function hasDraft(masterId: string): boolean {
    const draft = drafts[masterId]
    return Boolean(draft && Object.keys(draft).length > 0)
  }

  async function saveDraft(masterId: string) {
    const draft = drafts[masterId]
    if (!draft || Object.keys(draft).length === 0) return
    setSavingId(masterId)
    try {
      await patch(masterId, draft)
      clearDraft(masterId)
      pushToast({ message: 'Competition saved', type: 'success' })
    } catch {
      pushToast({ message: 'Failed to save competition', type: 'error' })
    } finally {
      setSavingId(null)
    }
  }

  function openCompleteModal(comp: UserCompetition) {
    const unit = comp.units ?? 'kg'
    setCompleteForm({ body_weight_kg: comp.body_weight_kg ?? comp.weight_class_kg ?? 0, unit, report: reportFromComp(comp) })
    setShowCompleteModal(comp.master_id)
  }

  async function handleMarkComplete(masterId: string) {
    try {
      const results = deriveResultsFromReport(completeForm.report)
      await complete(masterId, results, completeForm.body_weight_kg, completeForm.report)
      setShowCompleteModal(null)
      pushToast({ message: 'Competition marked as completed', type: 'success' })
    } catch { pushToast({ message: 'Failed to mark competition as completed', type: 'error' }) }
  }

  function updateCompleteReport(updates: Partial<PostMeetReport>) {
    setCompleteForm((prev) => ({ ...prev, report: { ...prev.report, ...updates } }))
  }

  function updateCompleteAttempt(index: number, updates: Partial<CompetitionAttempt>) {
    setCompleteForm((prev) => {
      const attempts = prev.report.attempts.map((attempt, i) => {
        if (i !== index) return attempt
        const next = { ...attempt, ...updates }
        if (updates.result && updates.result !== 'missed') { next.miss_reasons = []; next.miss_category = null }
        return normalizeAttempt(next, attempt.lift, attempt.attempt_number)
      })
      return { ...prev, report: { ...prev.report, attempts } }
    })
  }

  function calculateDotsScore(comp: UserCompetition): { dots: number; label: string } | null {
    const total = comp.user_status === 'completed' ? comp.results?.total_kg : comp.targets?.total_kg
    if (!total) return null
    const bodyweight = comp.body_weight_kg || comp.weight_class_kg
    if (!bodyweight) return null
    return { dots: calculateDots(total, bodyweight, sex), label: comp.user_status === 'completed' ? 'Actual' : 'Projected' }
  }

  const today = format(new Date(), 'yyyy-MM-dd')
  const sortedCompetitions = useMemo(
    () => competitions
      .filter((comp) => comp.user_status !== 'available' || (comp.end_date ?? comp.start_date) >= today)
      .filter((comp) => !stateFilter || (comp.venue_state ?? '').toLowerCase() === stateFilter.toLowerCase())
      .sort((a, b) => a.start_date.localeCompare(b.start_date)),
    [competitions, stateFilter, today],
  )

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Stack gap={0}>
          <Group gap="xs">
            <Text component={Link} to="/designer" size="sm" c="dimmed" style={{ textDecoration: 'none' }}>Designer</Text>
            <Text c="dimmed">/</Text>
            <h1 className="if-mock-title">Competitions</h1>
          </Group>
          <Text c="dimmed" size="sm" mt={4}>Browse upcoming competitions. Master details are read-only — edit only your personal fields.</Text>
        </Stack>
      </Group>

      <Paper withBorder p="md">
        <Group gap="md" align="flex-end">
          <TextInput label="Country" value={rankingCountry ?? ''} readOnly style={{ minWidth: 120 }} description="From your ranking settings" />
          <Select label="State / Region" placeholder="All States" data={stateOptions} value={selectedState} onChange={setSelectedState} style={{ minWidth: 180 }} searchable />
          <Button leftSection={<Search size={16} />} onClick={handleSearch} loading={isLoading}>Search</Button>
        </Group>
      </Paper>

      {isLoading && competitions.length === 0 ? (
        <Paper withBorder p="xl"><Group justify="center"><Text c="dimmed">Loading competitions...</Text></Group></Paper>
      ) : sortedCompetitions.length === 0 ? (
        <Paper withBorder p="xl"><Group justify="center"><Text c="dimmed">No competitions found for this filter.</Text></Group></Paper>
      ) : (
        <Accordion variant="separated">
          {sortedCompetitions
            .filter((comp) => Boolean(comp.master_id))
            .map((comp) => {
            const view = effectiveComp(comp.master_id, comp)
            const dotsResult = calculateDotsScore(view)
            const effRegStatus = effectiveRegistrationStatus(comp)
            const isCancelled = comp.cancelled
            const isAvailable = view.user_status === 'available'
            const isDisabled = isCancelled
            const unit = view.units ?? 'kg'
            const isDirty = hasDraft(comp.master_id)
            const isSaving = savingId === comp.master_id
            const regLabel = effRegStatus === 'cancelled' ? 'Cancelled' : effRegStatus === 'closed' ? 'Closed' : effRegStatus === 'open' ? 'Open' : 'Unknown'
            const regTone = effRegStatus === 'cancelled' ? 'red' : effRegStatus === 'closed' ? 'gray' : effRegStatus === 'open' ? 'green' : 'gray'

            return (
              <Accordion.Item key={comp.master_id} value={comp.master_id} style={isCancelled ? { opacity: 0.5 } : undefined}>
                <Accordion.Control>
                  <Group gap="sm" wrap="nowrap">
                    <Trophy size={20} style={{ color: isCancelled ? 'var(--mantine-color-gray-6)' : view.user_status === 'completed' ? 'var(--mantine-color-green-6)' : view.user_status === 'confirmed' ? 'var(--mantine-color-blue-6)' : 'var(--mantine-color-yellow-6)' }} />
                    <Stack gap={0}>
                      <Text fw={500}>{comp.name}</Text>
                      <Text size="xs" c="dimmed">{formatDateRange(comp)} {'\u2022'} {comp.federation_label || 'No federation'} {'\u2022'} {venueDisplay(comp)}</Text>
                    </Stack>
                    <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                      <Text fw={500} truncate>{comp.name}</Text>
                      <Text size="xs" c="dimmed" truncate>{formatDateRange(comp)} {'\u2022'} {comp.federation_label || 'No federation'} {'\u2022'} {venueDisplay(comp)}</Text>
                    </Stack>
                    <Group gap={6} wrap="nowrap" style={{ flexShrink: 0, marginLeft: 'auto' }}>
                      <Badge variant="light" color={STATUS_COLORS[view.user_status] ?? 'gray'}>{STATUS_LABELS[view.user_status] ?? view.user_status}</Badge>
                      {isDirty && <Badge variant="light" color="yellow">Unsaved</Badge>}
                      {isCancelled && <Badge variant="light" color="red">Cancelled</Badge>}
                    </Group>
                  </Group>
                </Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="md">
                    <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
                      <TextInput label="Name" value={comp.name} readOnly />
                      <TextInput label="Dates" value={formatDateRange(comp)} readOnly />
                      <TextInput label="Federation" value={comp.federation_label || ''} readOnly />
                      <Stack gap={4}>
                        <Text size="sm" c="dimmed">Registration</Text>
                        {comp.registration_url ? (
                          <Group gap="xs" wrap="nowrap">
                            <Badge variant="light" color={regTone}>{regLabel}</Badge>
                            <Button
                              component="a"
                              href={comp.registration_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              variant="light"
                              size="xs"
                              leftSection={<ExternalLink size={12} />}
                            >
                              Register
                            </Button>
                          </Group>
                        ) : (
                          <Badge variant="light" color={regTone}>{regLabel}</Badge>
                        )}
                      </Stack>
                    </SimpleGrid>
                    <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
                      <TextInput label="Venue" value={venueDisplay(comp)} readOnly />
                      <TextInput label="Testing" value={comp.testing_status} readOnly />
                      <TextInput label="Event Type" value={comp.event_type || 'Unknown'} readOnly />
                      {comp.website_url ? (
                        <Stack gap={4}>
                          <Text size="sm" c="dimmed">Website</Text>
                          <Button
                            component="a"
                            href={comp.website_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            variant="light"
                            size="xs"
                            leftSection={<ExternalLink size={12} />}
                            style={{ alignSelf: 'flex-start' }}
                          >
                            Open Website
                          </Button>
                        </Stack>
                      ) : null}
                    </SimpleGrid>
                    <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
                      <Select label="Entry units" value={unit} data={[{ value: 'kg', label: 'Kilograms' }, { value: 'lb', label: 'Pounds' }]} onChange={(v) => { if (v && !isDisabled) setDraft(comp.master_id, { units: v as 'kg' | 'lb' }) }} disabled={readOnly || isCancelled} allowDeselect={false} />
                      <Select label="Your Status" value={view.user_status} data={STATUS_OPTIONS} onChange={(v) => { if (v && !isDisabled) setDraft(comp.master_id, { user_status: v as UserCompetition['user_status'] }) }} disabled={readOnly || isCancelled} />
                      <DraftNumberInput label={`Weight Class (${unit})`} value={view.weight_class_kg} toDisplay={(kg) => toDisplayUnit(kg, unit)} fromDisplay={(value) => fromDisplayUnit(value, unit)} isValid={isPositive} onValueChange={(next) => { if (!readOnly && !isCancelled) setDraft(comp.master_id, { weight_class_kg: next }) }} disabled={readOnly || isCancelled} />
                      {view.user_status === 'completed' && <DraftNumberInput label={`Body Weight (${unit})`} value={view.body_weight_kg} toDisplay={(kg) => toDisplayBodyweight(kg, unit)} fromDisplay={(value) => fromDisplayBodyweight(value, unit)} isValid={isPositive} onValueChange={(next) => { if (!readOnly && !isCancelled) setDraft(comp.master_id, { body_weight_kg: next }) }} disabled={readOnly || isCancelled} />}
                      <Checkbox mt={30} label="Hotel required" checked={view.hotel_required} onChange={(event) => { if (!readOnly && !isCancelled) setDraft(comp.master_id, { hotel_required: event.currentTarget.checked }) }} disabled={readOnly || isCancelled} />
                      <Checkbox mt={30} label="Exclude from projections" checked={view.exclude_from_calibration} onChange={(event) => { if (!readOnly && !isCancelled) setDraft(comp.master_id, { exclude_from_calibration: event.currentTarget.checked }) }} disabled={readOnly || isCancelled} />
                    </SimpleGrid>
                    <Stack gap="xs">
                      <Text size="xs" c="dimmed">{view.user_status === 'completed' ? `Results (${unit})` : `Targets (${unit})`}</Text>
                      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="md">
                        {(['squat_kg', 'bench_kg', 'deadlift_kg', 'total_kg'] as const).map((lift) => (
                          <DraftNumberInput key={lift} label={lift.replace('_kg', '')} value={view.user_status === 'completed' ? view.results?.[lift] : view.targets?.[lift]} toDisplay={(kg) => toDisplayUnit(kg, unit)} fromDisplay={(value) => fromDisplayUnit(value, unit)} isValid={isNonNegative} onValueChange={(next) => {
                            if (readOnly || isCancelled) return
                            const v = next ?? 0
                            const field = view.user_status === 'completed' ? 'results' : 'targets'
                            const currentField = view[field] || { squat_kg: 0, bench_kg: 0, deadlift_kg: 0, total_kg: 0 }
                            const newLifts = { squat_kg: currentField.squat_kg || 0, bench_kg: currentField.bench_kg || 0, deadlift_kg: currentField.deadlift_kg || 0, [lift]: v }
                            const newTotal = newLifts.squat_kg + newLifts.bench_kg + newLifts.deadlift_kg
                            setDraft(comp.master_id, { [field]: { ...currentField, [lift]: v, total_kg: newTotal } } as UserCompetitionUpdate)
                          }} disabled={lift === 'total_kg' || (view.user_status === 'completed' && Boolean(view.post_meet_report)) || readOnly || isCancelled} />
                        ))}
                      </SimpleGrid>
                    </Stack>
                    {dotsResult && !isAvailable && (
                      <Paper bg="var(--mantine-color-default)" p="sm" radius="md">
                        <Group gap="sm"><Target size={16} style={{ color: 'var(--mantine-color-blue-6)' }} /><Text size="sm"><Text span c="dimmed">{dotsResult.label} DOTS:</Text>{' '}<Text span fw={700} ff="monospace">{dotsResult.dots.toFixed(2)}</Text></Text></Group>
                      </Paper>
                    )}
                    {view.post_meet_report && (
                      <Paper bg="var(--mantine-color-default)" p="sm" radius="md">
                        <Stack gap="sm">
                          <Group justify="space-between" align="center"><Text size="sm" fw={500}>Post-meet report</Text><Badge variant="light" color="green">{formatAttemptSummary(view.post_meet_report)}</Badge></Group>
                          <Text size="sm"><Text span c="dimmed">Sleep:</Text> {view.post_meet_report.sleep_hours ?? ''} h</Text>
                        </Stack>
                      </Paper>
                    )}
                    <Textarea label="Notes" value={view.notes || ''} onChange={(e) => { if (!readOnly && !isCancelled) setDraft(comp.master_id, { notes: e.currentTarget.value }) }} rows={2} placeholder="Competition notes..." autosize disabled={readOnly || isCancelled} />
                    <Group justify="space-between" pt="sm">
                      <Button
                        leftSection={<Save size={14} />}
                        onClick={() => saveDraft(comp.master_id)}
                        disabled={readOnly || isCancelled || !isDirty || isSaving}
                        loading={isSaving}
                        size="sm"
                      >
                        {isSaving ? 'Saving...' : 'Save'}
                      </Button>
                      <Group gap="sm">
                        {view.user_status !== 'completed' && new Date(comp.start_date) < new Date() && !isCancelled && (
                          <Button variant="light" color="green" size="sm" leftSection={<CheckCircle size={14} />} onClick={() => openCompleteModal(comp)} disabled={readOnly}>Mark as Completed</Button>
                        )}
                        {view.user_status === 'completed' && !isCancelled && (
                          <Button variant="light" color="green" size="sm" leftSection={<CheckCircle size={14} />} onClick={() => openCompleteModal(comp)} disabled={readOnly}>{view.post_meet_report ? 'Edit Post-Meet Report' : 'Add Post-Meet Report'}</Button>
                        )}
                      </Group>
                    </Group>
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            )
          })}
        </Accordion>
      )}

      <Modal opened={showCompleteModal !== null} onClose={() => setShowCompleteModal(null)} title="Post-Meet Report" size="xl">
        <Stack gap="md">
          <Text size="sm" c="dimmed">Log the attempt card and meet-day context.</Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
            <DraftNumberInput label={`Body Weight at Weigh-in (${completeForm.unit})`} value={completeForm.body_weight_kg || null} toDisplay={(kg) => toDisplayBodyweight(kg, completeForm.unit)} fromDisplay={(value) => fromDisplayBodyweight(value, completeForm.unit)} isValid={isPositive} onValueChange={(next) => setCompleteForm((p) => ({ ...p, body_weight_kg: next ?? 0 }))} disabled={readOnly} />
            <DraftNumberInput label="Sleep before meet (hours)" value={completeForm.report.sleep_hours} isValid={(value) => value >= 0 && value <= 24} onValueChange={(next) => updateCompleteReport({ sleep_hours: next })} disabled={readOnly} />
            <DraftNumberInput label="Attempt selection grade" placeholder="1-5" value={completeForm.report.attempt_selection_grade} isValid={(value) => Number.isInteger(value) && value >= 1 && value <= 5} commitOnlyValid onValueChange={(next) => updateCompleteReport({ attempt_selection_grade: next as 1 | 2 | 3 | 4 | 5 | null })} disabled={readOnly} />
          </SimpleGrid>
          <Text size="sm" fw={500}>Attempt Card</Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
            {completeForm.report.attempts.map((attempt, index) => (
              <Paper key={attempt.lift + '-' + attempt.attempt_number} withBorder p="xs">
                <Text size="xs" fw={500}>{LIFT_LABELS[attempt.lift]} {attempt.attempt_number}</Text>
                <Group gap="xs" mt={4}>
                  <DraftNumberInput placeholder={completeForm.unit} value={attempt.kg} toDisplay={(kg) => toDisplayUnit(kg, completeForm.unit)} fromDisplay={(value) => fromDisplayUnit(value, completeForm.unit)} isValid={isPositive} onValueChange={(next) => updateCompleteAttempt(index, { kg: next })} size="xs" style={{ width: 70 }} disabled={readOnly} aria-label={`${attempt.lift} attempt ${attempt.attempt_number} weight`} />
                  <Select value={attempt.result} data={ATTEMPT_RESULT_OPTIONS} onChange={(value) => updateCompleteAttempt(index, { result: (value || 'not_taken') as CompetitionAttemptResult })} size="xs" style={{ width: 100 }} disabled={readOnly} />
                </Group>
              </Paper>
            ))}
          </SimpleGrid>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <Textarea label="Warm-up timing" value={completeForm.report.warmup_timing} onChange={(e) => updateCompleteReport({ warmup_timing: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
            <Textarea label="Sleep / travel" value={completeForm.report.travel_notes} onChange={(e) => updateCompleteReport({ travel_notes: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
            <Textarea label="Food before" value={completeForm.report.pre_meet_food} onChange={(e) => updateCompleteReport({ pre_meet_food: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
            <Textarea label="Food during" value={completeForm.report.during_meet_food} onChange={(e) => updateCompleteReport({ during_meet_food: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
            <DraftNumberInput label="Caffeine total (mg)" value={completeForm.report.caffeine_mg} isValid={isNonNegative} onValueChange={(next) => updateCompleteReport({ caffeine_mg: next })} disabled={readOnly} />
            <Textarea label="Caffeine timing" value={completeForm.report.caffeine_timing} onChange={(e) => updateCompleteReport({ caffeine_timing: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
            <Textarea label="Equipment issues" value={completeForm.report.equipment_issues} onChange={(e) => updateCompleteReport({ equipment_issues: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
            <Textarea label="Commands missed" value={completeForm.report.commands_missed} onChange={(e) => updateCompleteReport({ commands_missed: e.currentTarget.value })} autosize minRows={2} disabled={readOnly} />
          </SimpleGrid>
          <Textarea label="Meet notes" value={completeForm.report.notes} onChange={(e) => updateCompleteReport({ notes: e.currentTarget.value })} autosize minRows={3} disabled={readOnly} />
          <Group justify="flex-end" gap="sm" pt="sm">
            <Button variant="default" onClick={() => setShowCompleteModal(null)}>Cancel</Button>
            <Button onClick={() => showCompleteModal && handleMarkComplete(showCompleteModal)} disabled={readOnly}>Complete</Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  )
}
